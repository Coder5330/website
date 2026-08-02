// chat-notify: Supabase Edge Function
// Triggered by a DB webhook on chat_messages INSERT
// Sends email notifications via Brevo to conversation members — max 1 email per user per conversation per 4 hours

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const BREVO_API_KEY = Deno.env.get('BREVO_API_KEY')!;
const SITE_URL = Deno.env.get('SITE_URL') ?? 'https://skillhub.jldev.me';

const COOLDOWN_HOURS = 4;

// Redirect emails for accounts with fake/placeholder addresses to real ones
const EMAIL_OVERRIDES: Record<string, string> = {
  'owner@gmail.com': 'joshualimky@gmail.com',
  'admin@gmail.com': 'joshualimky@gmail.com',
};

// ── Profanity censor ──────────────────────────────────────────────────────────
// Mirrors censor.js on the frontend. Applied unconditionally here: an email
// sits in an inbox where the recipient never opted in, unlike a chat window.
const PROFANITY_LIST = ["anal","arse","arsehole","ass","asshole","bastard","bitch","bollock","bollocks","boner","boob","boobs","bullshit","buttplug","clit","cock","crap","cum","cunt","damn","dick","dildo","dipshit","douche","douchebag","fag","faggot","fuck","fucked","fucker","fucking","goddamn","hell","jackass","jerkoff","motherfucker","nigga","nigger","penis","piss","pissed","prick","pussy","shit","shithead","slut","sonofabitch","tit","tits","twat","vagina","wank","whore"];

const LEET: Record<string, string> = {
  a: 'a@4', b: 'b8', c: 'c(', e: 'e3', g: 'g9', i: 'i1!|',
  l: 'l1', o: 'o0', s: 's5$', t: 't7', u: 'uv',
};

const SUFFIX = '(?:s|es|ed|ing|er|ers|ies|y|ty)?';
const EDGE = '[\\w@$!|]';

function wordPattern(word: string): string {
  const letters = word.split('').map(ch => `[${LEET[ch] ?? ch}]+`);
  return letters.join(word.length > 3 ? '[\\W_]?' : '');
}

const PROFANITY_RE = new RegExp(
  `(?<!${EDGE})(` +
    [...PROFANITY_LIST].sort((a, b) => b.length - a.length).map(wordPattern).join('|') +
  ')' + SUFFIX + `(?!${EDGE})`,
  'gi',
);

function censorText(text: string): string {
  const normalized = String(text ?? '').normalize('NFKC').replace(/[​-‍﻿]/g, '');
  return normalized.replace(PROFANITY_RE, m => m[0] + '*'.repeat(m.length - 1));
}

// User-supplied strings are interpolated into the email HTML below, so they
// have to be escaped or a message containing markup breaks (or injects into)
// the email body.
function escapeHtml(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const clean = (s: string) => escapeHtml(censorText(s));

Deno.serve(async (req) => {
  try {
    const payload = await req.json();
    const msg = payload.record ?? payload;
    if (!msg?.id) return new Response('no record', { status: 200 });

    const { conversation_id, sender_id, content } = msg;
    if (!conversation_id || !sender_id || !content) return new Response('missing fields', { status: 200 });

    const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

    // 1. Get sender info
    const { data: sender } = await sb
      .from('users')
      .select('email, display_name')
      .eq('id', sender_id)
      .single();

    const senderName = sender?.display_name || sender?.email || 'Someone';

    // 2. Get conversation name + all members except sender
    const [{ data: conv }, { data: members }] = await Promise.all([
      sb.from('conversations').select('name').eq('id', conversation_id).single(),
      sb.from('conversation_members')
        .select('user_id')
        .eq('conversation_id', conversation_id)
        .neq('user_id', sender_id),
    ]);

    if (!members || members.length === 0) return new Response('no recipients', { status: 200 });

    // 3. Get emails for all recipients
    const memberIds = members.map((m: any) => m.user_id);
    const { data: users } = await sb
      .from('users')
      .select('id, email, display_name')
      .in('id', memberIds);

    if (!users || users.length === 0) return new Response('no user emails', { status: 200 });

    // 4. Check cooldown — skip users already notified about this conversation recently
    const cooldownCutoff = new Date(Date.now() - COOLDOWN_HOURS * 60 * 60 * 1000).toISOString();
    const { data: recentlySent } = await sb
      .from('chat_email_log')
      .select('user_id')
      .eq('conversation_id', conversation_id)
      .in('user_id', memberIds)
      .gt('sent_at', cooldownCutoff);

    const alreadyNotified = new Set((recentlySent ?? []).map((r: any) => r.user_id));
    const eligibleUsers = users
      .filter((u: any) => !alreadyNotified.has(u.id) && u.email)
      .map((u: any) => ({ ...u, email: EMAIL_OVERRIDES[u.email] ?? u.email }));

    if (eligibleUsers.length === 0) return new Response(JSON.stringify({ sent: 0, reason: 'all on cooldown' }), { status: 200 });

    // 5. Build email content — censor before truncating so masking can't be cut in half
    const convName = conv?.name || `Chat with ${senderName}`;
    const censored = censorText(content);
    const preview = escapeHtml(censored.length > 120 ? censored.slice(0, 120) + '…' : censored);
    const safeSender = clean(senderName);
    const safeConv = clean(convName);

    // 6. Send emails + log them
    const results = await Promise.allSettled(
      eligibleUsers.map(async (u: any) => {
        const recipientName = u.display_name || u.email;

        const res = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'api-key': BREVO_API_KEY,
          },
          body: JSON.stringify({
            sender: { name: 'Skill Hub', email: 'noreply@jldev.me' },
            to: [{ email: u.email, name: recipientName }],
            subject: `${censorText(senderName)} sent a message in ${censorText(convName)}`,
            htmlContent: `
              <div style="font-family:monospace;background:#0f172a;color:#e2e8f0;padding:32px;border-radius:12px;max-width:480px;margin:0 auto">
                <p style="font-size:10px;letter-spacing:3px;color:#00f5ff;margin:0 0 12px">SKILL HUB</p>
                <h2 style="margin:0 0 8px;font-size:18px;color:#f1f5f9">New message from ${safeSender}</h2>
                <p style="font-size:12px;color:#64748b;margin:0 0 20px">${safeConv}</p>
                <div style="background:#131f35;border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:16px;font-size:13px;color:#cbd5e1;line-height:1.6">
                  ${preview}
                </div>
                <a href="${SITE_URL}/chat/index.html" style="display:inline-block;margin-top:20px;padding:10px 20px;background:rgba(0,245,255,0.1);border:1px solid rgba(0,245,255,0.3);border-radius:8px;color:#00f5ff;text-decoration:none;font-size:12px;letter-spacing:1px">
                  open chat →
                </a>
                <p style="margin-top:24px;font-size:10px;color:#334155">You're getting this because you have an account on Skill Hub.</p>
              </div>
            `,
          }),
        });

        if (res.ok) {
          // Log successful send so we don't email again within cooldown window
          await sb.from('chat_email_log').upsert(
            { user_id: u.id, conversation_id, sent_at: new Date().toISOString() },
            { onConflict: 'user_id,conversation_id' }
          );
        }
      })
    );

    const sent = results.filter(r => r.status === 'fulfilled').length;
    return new Response(JSON.stringify({ sent }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('chat-notify error:', err);
    return new Response(String(err), { status: 500 });
  }
});

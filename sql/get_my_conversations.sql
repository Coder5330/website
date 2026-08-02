-- Sidebar conversation list for chat/.
--
-- Kept here for reference only: the live definition lives in Supabase and must
-- be applied there via the SQL editor. Update this file whenever you change it.
--
-- Deleted messages return the literal 'Message deleted' rather than their
-- content, so the sidebar preview never leaks text that was removed from the
-- thread (and the content never reaches the browser at all).

CREATE OR REPLACE FUNCTION public.get_my_conversations()
 RETURNS TABLE(
   conversation_id uuid,
   conv_name text,
   other_user_id uuid,
   other_display_name text,
   other_email text,
   last_message text,
   last_message_at timestamp with time zone,
   sender_id uuid,
   last_read_at timestamp with time zone
 )
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  SELECT DISTINCT ON (cm.conversation_id)
    cm.conversation_id,
    c.name,
    (SELECT cm2.user_id
       FROM conversation_members cm2
      WHERE cm2.conversation_id = cm.conversation_id
        AND cm2.user_id != auth.uid()
      LIMIT 1),
    (SELECT u.display_name
       FROM conversation_members cm2
       JOIN users u ON u.id = cm2.user_id
      WHERE cm2.conversation_id = cm.conversation_id
        AND cm2.user_id != auth.uid()
      LIMIT 1),
    (SELECT u.email
       FROM conversation_members cm2
       JOIN users u ON u.id = cm2.user_id
      WHERE cm2.conversation_id = cm.conversation_id
        AND cm2.user_id != auth.uid()
      LIMIT 1),
    msg.content,
    msg.ts,
    msg.sid,
    cm.last_read_at
  FROM conversation_members cm
  JOIN conversations c ON c.id = cm.conversation_id
  LEFT JOIN LATERAL (
    SELECT
      CASE WHEN chat_messages.deleted IS TRUE
           THEN 'Message deleted'
           ELSE chat_messages.content
      END                      AS content,
      chat_messages.created_at AS ts,
      chat_messages.sender_id  AS sid
    FROM chat_messages
    WHERE chat_messages.conversation_id = cm.conversation_id
    ORDER BY chat_messages.created_at DESC
    LIMIT 1
  ) msg ON true
  WHERE cm.user_id = auth.uid()
  ORDER BY cm.conversation_id, msg.ts DESC NULLS LAST;
END;
$function$;

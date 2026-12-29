"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { openDirectMessage, readConnectChat, sendConnectMessage, setConnectChatActive } from "./actions";
import type { ConnectProfile } from "./model";
import { encodeMentions } from "./mentions";
import { DashboardIcon } from "../navigation";
import { createActiveChatPresence } from "./active-chat-presence";
import { PresenceAvatar, presenceLabel, useAppPresence } from "./app-presence";

function Avatar({ profile }: { profile: ConnectProfile | undefined }) {
  const [failed, setFailed] = useState(false);
  const initials =
    profile?.display_name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0])
      .join("") || "?";
  const url = profile?.avatar_url;
  const safeProfilePath = url && /^\/account\/profile\/photo\/[\da-f-]{36}$/i.test(url);
  return (
    <span className="eba-connect__avatar" aria-hidden="true">
      {(url?.startsWith("https://") || safeProfilePath) && !failed ? (
        <Image
          src={url}
          alt=""
          width={34}
          height={34}
          unoptimized
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        initials.toUpperCase()
      )}
    </span>
  );
}

export function Person({
  profile,
  isSelf,
  avatarOnly,
  showPresence = false,
}: {
  profile: ConnectProfile | undefined;
  isSelf: boolean;
  avatarOnly?: boolean;
  showPresence?: boolean;
}) {
  const [error, action, pending] = useActionState(openDirectMessage, null);
  const name = profile?.display_name ?? "Former member";
  const presence = useAppPresence(profile?.user_id);
  const identity = (
    <>
      {showPresence ? <PresenceAvatar userId={profile?.user_id}><Avatar profile={profile}/></PresenceAvatar> : <Avatar profile={profile}/>}
      {!avatarOnly && (
        <>
          <span>{name}</span>
          {isSelf && <small className="eba-connect__self">You</small>}
        </>
      )}
    </>
  );
  if (!profile || isSelf) return <span className="eba-connect__person">{identity}</span>;

  return (
    <form action={action}>
      <input type="hidden" name="recipient" value={profile.user_id} />
      <button
        type="submit"
        className="eba-connect__person"
        disabled={pending}
        aria-label={`Open chat with ${name}${showPresence ? `, ${presenceLabel(presence)}` : ""}`}
      >
        {identity}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

export function Members({
  members,
  userId,
  title = "EBA General members",
  description = "Select a teammate to start a private chat.",
  allowDirectMessage = true,
}: {
  members: ConnectProfile[];
  userId: string;
  title?: string;
  description?: string;
  allowDirectMessage?: boolean;
}) {
  const [search, setSearch] = useState("");
  const matches = members.filter((member) =>
    member.display_name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <details className="eba-connect__members">
      <summary>
        <DashboardIcon path="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zm4-4a4 4 0 0 1 0 8" />
        Members <span className="eba-connect__member-count">{members.length}</span>
      </summary>
      <div className="eba-connect__member-panel">
        <header>
          <strong>{title}</strong>
          <p>{description}</p>
        </header>
        <label className="eba-connect__member-search">
          <span className="sr-only">Search members</span>
          <DashboardIcon path="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm5 12 5 5" />
          <input
            type="search"
            placeholder="Find a teammate"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        {matches.length ? (
          <ul>
            {matches.map((member) => (
              <li key={member.user_id}>
                {allowDirectMessage ? (
                  <Person profile={member} isSelf={member.user_id === userId} />
                ) : (
                  <span className="eba-connect__person">
                    <Avatar profile={member} />
                    {member.display_name}
                    {member.user_id === userId && <small className="eba-connect__self">You</small>}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p>No matching members.</p>
        )}
      </div>
    </details>
  );
}

export function ConnectComposer({
  conversation,
  body,
  setBody,
  members,
  attachmentControl,
  emojiControl,
  voiceControl,
  closePicker,
}: {
  conversation: string;
  body: string;
  setBody: (value: string) => void;
  members: ConnectProfile[];
  attachmentControl: ReactNode;
  emojiControl: ReactNode;
  voiceControl: ReactNode;
  closePicker: () => void;
}) {
  const retryId = useRef<string | null>(null);
  const [saved,setSaved]=useState(false);
  const tagged = useRef(new Map<string, string>());
  const [mentionOpen, setMentionOpen] = useState(false);
  const match = mentionOpen ? /(?:^|\s)@([^@\n]*)$/.exec(body) : null;
  const suggestions = match
    ? members
        .filter((member) =>
          member.display_name.toLowerCase().includes(match[1].trim().toLowerCase()),
        )
        .slice(0, 8)
    : [];
  const [error, action, sending] = useActionState(
    async (previous: string | null, form: FormData) => {
      retryId.current ??= crypto.randomUUID();
      form.set("clientId", retryId.current);
      form.set("body", encodeMentions(body, tagged.current));
      try {
        const result = await sendConnectMessage(previous, form);
        if (!result) {
          setSaved(true);
          retryId.current = null;
          tagged.current.clear();
          setMentionOpen(false);
          setBody("");
        }
        return result;
      } catch {
        return "Message could not be sent. Try again.";
      }
    },
    null,
  );
  const deliveryState = sending ? "Sending…" : error ? "Failed to send · retry with the same message ID" : saved ? "Saved" : null;

  return (
    <form className="eba-connect__composer" action={action}>
      <input type="hidden" name="conversation" value={conversation} />
      <div className="eba-connect__message-bar">
        {attachmentControl}
        <textarea
          id="connect-message"
          aria-label="Type a message…"
          name="body"
          rows={1}
          placeholder="Type a message…"
          required
          maxLength={4000}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing &&
              !suggestions.length
            ) {
              event.preventDefault();
              if (!sending && body.trim()) event.currentTarget.form?.requestSubmit();
            }
          }}
          value={body}
          onFocus={closePicker}
          readOnly={sending}
          onChange={(event) => {
            retryId.current = null;
            setSaved(false);
            setBody(event.target.value);
            setMentionOpen(true);
          }}
        />
        {emojiControl}
        {voiceControl}
        <button type="submit" className="eba-connect__send-icon" disabled={sending || !body.trim()}
          aria-label={sending ? "Sending message" : "Send message"} title={sending ? "Sending…" : "Send message"}
          aria-busy={sending}>
          <DashboardIcon path="m3 4 18 8-18 8 4-8-4-8zm4 8h14" />
        </button>
      </div>
      {deliveryState && <div className="eba-connect__send-state" role={error?"alert":"status"}><span>{error || deliveryState}</span>{error&&<button type="submit" disabled={sending || !body.trim()}>Retry</button>}</div>}
      {suggestions.length > 0 && (
        <ul className="eba-connect__mentions" aria-label="Tag a teammate">
          {suggestions.map((member) => (
            <li key={member.user_id}>
              <button
                type="button"
                onClick={() => {
                  tagged.current.set(member.display_name, member.user_id);
                  retryId.current = null;
                  setBody(body.slice(0, body.lastIndexOf("@")) + "@" + member.display_name + " ");
                  setMentionOpen(false);
                }}
              >
                @{member.display_name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

export function ReadConversation({
  conversation,
  through,
  unread,
}: {
  conversation: string;
  through: number | undefined;
  unread: number;
}) {
  const router = useRouter();

  useEffect(() => {
    const presence = createActiveChatPresence((active) => setConnectChatActive(conversation, active));
    const updateActive = () => presence.update(!document.hidden && document.hasFocus());
    updateActive();
    const timer = setInterval(() => presence.update(!document.hidden && document.hasFocus(), true), 15000);
    document.addEventListener("visibilitychange", updateActive);
    window.addEventListener("focus", updateActive);
    window.addEventListener("blur", updateActive);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", updateActive);
      window.removeEventListener("focus", updateActive);
      window.removeEventListener("blur", updateActive);
      presence.dispose();
    };
  }, [conversation]);

  useEffect(() => {
    if (!through || !unread) return;
    let active = true;
    let reading = false;
    const mark = async () => {
      if (document.hidden || !document.hasFocus() || reading) return;
      reading = true;
      try {
        if ((await readConnectChat(conversation, through)) && active) router.refresh();
      } catch {
        return;
      } finally {
        reading = false;
      }
    };
    void mark();
    document.addEventListener("visibilitychange", mark);
    window.addEventListener("focus", mark);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", mark);
      window.removeEventListener("focus", mark);
    };
  }, [conversation, through, unread, router]);

  return null;
}

import { Suspense } from "react";
import DashboardLoading from "../loading";
import Link from "next/link";
import { requireOverviewAccess } from "../access";
import { DashboardShell } from "../dashboard-shell";
import { DashboardIcon } from "../navigation";
import { Members } from "./chat-controls";
import { MediaComposer } from "./media-composer";
import { ChatEditing } from "./chat-editing";
import { ChatHistory } from "./chat-history";
import { ConnectLanding } from "./connect-landing";
import { ConversationLive } from "./conversation-live";
import { chatDayLabels, loadChatHistory } from "./history-data";
import {
  departmentNames,
  generalId,
  isConversationId,
  type ConnectProfile,
  type ConnectRoom,
  type UnreadConversation,
} from "./model";

const route = "/dashboard/connect";
type Query = Record<string, string | string[] | undefined>;

export default function Connect({
  searchParams,
}: {
  searchParams: Promise<Query>;
}) {
  return (
    <Suspense fallback={<DashboardLoading />}>
      <ProtectedConnect searchParams={searchParams} />
    </Suspense>
  );
}

async function ProtectedConnect({
  searchParams,
}: {
  searchParams: Promise<Query>;
}) {
  const { client, role, user } = await requireOverviewAccess();

  if (role === "Employee") {
    const access = await client.rpc("employee_connect_access");


    if (access.error || access.data !== true) {
      return (
        <DashboardShell role={role} section="connect">
          <section className="eba-connect eba-connect--inbox">
            <h1>Messages</h1>
            <p className="eba-connect__notice" role="status">
              Employee Messages access is not enabled yet. Confirm the required
              access setup before retrying.
            </p>
          </section>
        </DashboardShell>
      );
    }
  }

  const params = await searchParams;
  const roomId =
    params.list !== "1" && isConversationId(params.chat)
      ? params.chat.toLowerCase()
      : null;
  const showList = roomId === null;

  const [directory, conversations, counts] = await Promise.all([
    client
      .from("connect_profiles")
      .select("user_id,display_name,avatar_url")
      .order("display_name")
      .returns<ConnectProfile[]>(),
    client
      .from("connect_conversations")
      .select("id,room_type,department,archived_at,member_low,member_high")
      .order("room_type")
      .order("department")
      .order("id")
      .returns<ConnectRoom[]>(),
    client.rpc("connect_unread_counts"),
  ]);

  const profiles = new Map(
    directory.data?.map((profile) => [profile.user_id, profile]),
  );
  const members = directory.data ?? [];
  const rooms = conversations.data ?? [];
  const unreadRows: UnreadConversation[] = Array.isArray(counts.data)
    ? counts.data
    : [];
  const unread = new Map(
    unreadRows.map((row) => [
      row.conversation_id,
      Number(row.unread_count),
    ]),
  );

  const selected = rooms.find(({ id }) => id === roomId);
  const general = selected?.room_type === "general";
  const department =
    selected?.room_type === "department" && selected.department
      ? departmentNames[selected.department] ?? selected.department
      : null;
  const archived = selected?.room_type === "legacy_shared";
  const groupRoom = selected ? selected.room_type !== "dm" : false;
  const partner =
    selected?.room_type === "dm"
      ? profiles.get(
          selected.member_low === user.id
            ? selected.member_high ?? ""
            : selected.member_low ?? "",
        )
      : undefined;

  const hasAccess =
    profiles.has(user.id) &&
    rooms.some(
      ({ id, room_type }) => id === generalId && room_type === "general",
    );

  const [messages, departmentMembersResult] = await Promise.all([
    roomId && selected && hasAccess
      ? loadChatHistory(client, roomId)
      : null,
    roomId && department
      ? client
          .rpc("connect_department_members", { room: roomId })
          .returns<ConnectProfile[]>()
      : Promise.resolve(null),
  ]);

  const departmentMembers: ConnectProfile[] = Array.isArray(
    departmentMembersResult?.data,
  )
    ? departmentMembersResult.data
    : [];

  const { today, yesterday } = chatDayLabels();
  const roomTitle = general
    ? "EBA General"
    : department ??
      (archived
        ? `${
            selected?.department
              ? departmentNames[selected.department] ?? selected.department
              : "Department"
          } history`
        : partner?.display_name ?? "Direct message");

  return (
    <DashboardShell role={role} section="connect" fullScreen={!showList} unreadMessageCount={counts.error ? null : unreadRows.reduce((sum, row) => sum + Number(row.unread_count), 0)}>
      <section
        className={
          showList ? "eba-connect eba-connect--inbox" : "eba-connect"
        }
        aria-label={!showList ? roomTitle : undefined}
        aria-labelledby={showList ? "connect-title" : undefined}
      >
        {showList && (
          <header className="eba-connect__landing-heading">
            <h1 id="connect-title">Messages</h1>
          </header>
        )}

        {directory.error || conversations.error ? (
          <p className="eba-connect__notice" role="status">
            Messages could not be loaded. Check that the messaging and
            private-room setup is complete, then refresh.
          </p>
        ) : !hasAccess ? (
          <p className="eba-connect__notice" role="status">
            Messages access has not been recorded. Sign out and sign in again
            once setup is complete.
          </p>
        ) : (
          <div
            className="eba-connect__grid"
            data-list={showList}
            data-general={groupRoom}
          >
            {showList && <ConnectLanding rooms={rooms} profiles={profiles} members={members} userId={user.id} unread={unread} unreadError={Boolean(counts.error)} />}

            {roomId && (
              <article
                className="eba-connect__chat"
                aria-label="Selected conversation"
              >
                {!selected && (
                  <Link href={route}>← Back to Messages</Link>
                )}

                {!selected ? (
                  <p>
                    This conversation is unavailable or you no longer have
                    access.
                  </p>
                ) : (
                  <>
                    <div className="eba-connect__chat-header">
                      <Link
                        className="eba-connect__header-back"
                        aria-label="Back to Messages"
                        title="Back to Messages"
                        href={route}
                      >
                        <DashboardIcon path="M19 12H5m6-6-6 6 6 6" />
                      </Link>

                      <div className="eba-connect__header-info">
                        {selected.room_type === "dm" ? <ConversationLive room={roomId} profile={partner}/> : <><h2>{roomTitle}</h2>
                        {department && (
                          <p className="eba-connect__private-indicator">Department conversation</p>
                        )}
                        {archived && (
                          <p className="eba-connect__private-indicator">Archived · read-only</p>
                        )}
                        </>}
                      </div>

                      {general && (
                        <Members members={members} userId={user.id} />
                      )}

                      {department &&
                        (departmentMembersResult?.error ? (
                          <p role="status">
                            Department members could not be loaded. Refresh
                            to retry.
                          </p>
                        ) : (
                          <Members
                            members={departmentMembers}
                            userId={user.id}
                            title={`${department} members`}
                            description="People in this conversation."
                            allowDirectMessage={false}
                          />
                        ))}
                    </div>

                    <ChatEditing key={roomId}>
                      {messages?.error || !messages ? (
                        <p role="status">
                          Messages could not be loaded or access changed.
                          Return to Messages and refresh.
                        </p>
                      ) : (
                        <ChatHistory
                          key={`history-${roomId}`}
                          conversation={roomId}
                          latest={messages}
                          members={members}
                          userId={user.id}
                          general={groupRoom}
                          visible={!showList}
                          today={today}
                          yesterday={yesterday}
                          unread={unread.get(roomId) ?? 0}
                        />
                      )}

                      <MediaComposer
                        key={roomId}
                        conversation={roomId}
                        canSend={!archived && (groupRoom || Boolean(partner))}
                        members={
                          department
                            ? departmentMembers.filter(
                                (member) => member.user_id !== user.id,
                              )
                            : groupRoom
                              ? members.filter(
                                  (member) => member.user_id !== user.id,
                                )
                              : partner
                                ? [partner]
                                : []
                        }
                      />
                    </ChatEditing>
                  </>
                )}
              </article>
            )}
          </div>
        )}
      </section>
    </DashboardShell>
  );
}

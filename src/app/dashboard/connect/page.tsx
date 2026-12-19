import { Suspense } from "react";
import DashboardLoading from "../loading";
import Link from "next/link";
import { requireOverviewAccess } from "../access";
import { DashboardShell } from "../dashboard-shell";
import { Members, Person } from "./chat-controls";
import { MediaComposer } from "./media-composer";
import { ChatEditing } from "./chat-editing";
import { ChatHistory } from "./chat-history";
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

function ConnectLanding({ rooms, profiles, members, userId, unread, unreadError }: {
  rooms: ConnectRoom[]; profiles: Map<string, ConnectProfile>; members: ConnectProfile[]; userId: string;
  unread: Map<string, number>; unreadError: boolean;
}) {
  const directRooms = rooms.filter((room) => room.room_type === "dm");
  const departmentRooms = rooms.filter((room) => room.room_type === "department");
  const archivedRooms = rooms.filter((room) => room.room_type === "legacy_shared");
  const badge = (roomId: string) => !unreadError && Boolean(unread.get(roomId)) ? (
    <span className="eba-connect__unread" aria-label={`${unread.get(roomId)} unread`}>{unread.get(roomId)}</span>
  ) : null;
  return <div className="eba-connect__board">
    <section className="eba-connect__rooms eba-connect__landing-card" aria-labelledby="connect-groups">
      <header className="eba-connect__landing-card-heading"><h2 id="connect-groups">Company &amp; Departments</h2><p>Shared and assigned department rooms</p></header>
      <nav className="eba-connect__room-list" aria-label="Company and department rooms">
        <Link className="eba-connect__general-row" href={{ pathname: route, query: { chat: generalId } }}>
          <span className="eba-connect__channel-mark" aria-hidden="true">#</span><strong>EBA General<small>Company-wide conversation</small></strong>{badge(generalId)}
        </Link>
        {departmentRooms.map((room) => <Link key={room.id} href={{ pathname: route, query: { chat: room.id } }} prefetch={false}>
          <span className="eba-connect__channel-mark" aria-hidden="true">#</span>
          <strong>{departmentNames[room.department ?? ""] ?? room.department ?? "Department"}<small>Private department room</small></strong>{badge(room.id)}
        </Link>)}
        {!departmentRooms.length && <p>No private department rooms are available to this account.</p>}
        {archivedRooms.length > 0 && <details className="eba-connect__legacy">
          <summary>Archived shared history</summary>
          {archivedRooms.map((room) => <Link key={room.id} href={{ pathname: route, query: { chat: room.id } }} prefetch={false}>
            {room.department ? departmentNames[room.department] ?? room.department : "Unmapped"} · Read-only history
          </Link>)}
        </details>}
      </nav>
      {unreadError && <p className="eba-connect__notice" role="status">Unread counts are unavailable. Refresh to try again.</p>}
    </section>
    <section className="eba-connect__rooms eba-connect__landing-card" aria-labelledby="connect-direct">
      <header className="eba-connect__landing-card-heading"><h2 id="connect-direct">Direct Messages</h2><p>Conversations and teammates</p></header>
      <nav className="eba-connect__room-list" aria-label="Direct messages">
        {directRooms.map((room) => {
          const other = profiles.get(room.member_low === userId ? room.member_high ?? "" : room.member_low ?? "");
          return <Link key={room.id} href={{ pathname: route, query: { chat: room.id } }} prefetch={false}>
            <span className="eba-connect__channel-mark eba-connect__channel-mark--person" aria-hidden="true">{other?.display_name.charAt(0).toUpperCase() || "?"}</span>
            <strong>{other?.display_name ?? "Former member"}</strong>{badge(room.id)}
          </Link>;
        })}
        {members.length <= 1 && <p>Waiting for team members to join</p>}
        {members.filter((member) => member.user_id !== userId && !directRooms.some((room) => room.member_low === member.user_id || room.member_high === member.user_id))
          .map((member) => <Person key={member.user_id} profile={member} isSelf={false} />)}
      </nav>
    </section>
  </div>;
}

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
                        href={route}
                      >
                        ←
                      </Link>

                      <div className="eba-connect__header-info">
                        {selected.room_type === "dm" ? <ConversationLive room={roomId} profile={partner}/> : <><h2>{roomTitle}</h2>
                        {department && (
                          <p className="eba-connect__private-indicator">
                            Private department room · active assigned members
                            and CEO/Admin oversight
                          </p>
                        )}
                        {archived && (
                          <p className="eba-connect__private-indicator">
                            Archived shared history · read-only · original
                            eligible readers only
                          </p>
                        )}
                        {!general && !department && !archived && (
                          <p>Private conversation</p>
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
                            description="Private to active department assignments and CEO/Admin oversight."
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

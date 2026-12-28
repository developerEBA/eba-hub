import Link from "next/link";
import { Person } from "./chat-controls";
import { AppPresenceProvider, PresenceAvatar } from "./app-presence";
import { departmentNames, generalId, type ConnectProfile, type ConnectRoom } from "./model";

export function ConnectLanding({ rooms, profiles, members, userId, unread, unreadError }: {
  rooms: ConnectRoom[]; profiles: Map<string, ConnectProfile>; members: ConnectProfile[]; userId: string;
  unread: Map<string, number>; unreadError: boolean;
}) {
  const directRooms = rooms.filter((room) => room.room_type === "dm");
  const departmentRooms = rooms.filter((room) => room.room_type === "department");
  const archivedRooms = rooms.filter((room) => room.room_type === "legacy_shared");
  const badge = (roomId: string) => !unreadError && Boolean(unread.get(roomId)) ? (
    <span className="eba-connect__unread" aria-label={`${unread.get(roomId)} unread`}>{unread.get(roomId)}</span>
  ) : null;
  return <AppPresenceProvider><div className="eba-connect__board">
    <section className="eba-connect__rooms eba-connect__landing-card" aria-labelledby="connect-groups">
      <header className="eba-connect__landing-card-heading"><h2 id="connect-groups">Company &amp; Departments</h2></header>
      <nav className="eba-connect__room-list" aria-label="Company and department rooms">
        <Link className="eba-connect__general-row" href={{ pathname: "/dashboard/connect", query: { chat: generalId } }}>
          <span className="eba-connect__channel-mark" aria-hidden="true">#</span><strong>EBA General<small>Company-wide conversation</small></strong>{badge(generalId)}
        </Link>
        {departmentRooms.map((room) => <Link key={room.id} href={{ pathname: "/dashboard/connect", query: { chat: room.id } }} prefetch={false}>
          <span className="eba-connect__channel-mark" aria-hidden="true">#</span>
          <strong>{departmentNames[room.department ?? ""] ?? room.department ?? "Department"}</strong>{badge(room.id)}
        </Link>)}
        {!departmentRooms.length && <p>No private department rooms are available to this account.</p>}
        {archivedRooms.length > 0 && <details className="eba-connect__legacy">
          <summary>Archived shared history</summary>
          {archivedRooms.map((room) => <Link key={room.id} href={{ pathname: "/dashboard/connect", query: { chat: room.id } }} prefetch={false}>
            {room.department ? departmentNames[room.department] ?? room.department : "Unmapped"} · Read-only history
          </Link>)}
        </details>}
      </nav>
      {unreadError && <p className="eba-connect__notice" role="status">Unread counts are unavailable. Refresh to try again.</p>}
    </section>
    <section className="eba-connect__rooms eba-connect__landing-card" aria-labelledby="connect-direct">
      <header className="eba-connect__landing-card-heading"><h2 id="connect-direct">Direct Messages</h2></header>
      <nav className="eba-connect__room-list" aria-label="Direct messages">
        {directRooms.map((room) => {
          const other = profiles.get(room.member_low === userId ? room.member_high ?? "" : room.member_low ?? "");
          return <Link key={room.id} href={{ pathname: "/dashboard/connect", query: { chat: room.id } }} prefetch={false}>
            <PresenceAvatar userId={other?.user_id}><span className="eba-connect__channel-mark eba-connect__channel-mark--person" aria-hidden="true">{other?.display_name.charAt(0).toUpperCase() || "?"}</span></PresenceAvatar>
            <strong>{other?.display_name ?? "Former member"}</strong>{badge(room.id)}
          </Link>;
        })}
        {members.length <= 1 && <p>Waiting for team members to join</p>}
        {members.filter((member) => member.user_id !== userId && !directRooms.some((room) => room.member_low === member.user_id || room.member_high === member.user_id))
          .map((member) => <Person key={member.user_id} profile={member} isSelf={false} showPresence />)}
      </nav>
    </section>
  </div></AppPresenceProvider>;
}

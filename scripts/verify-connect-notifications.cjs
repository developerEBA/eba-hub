/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
const original = require.extensions[".ts"];
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText, filename);
const { isActivelyViewingNotifiedConversation, hasUnviewedNotification } = require(path.join(root, "src/app/dashboard/notifications/notification-chime-model.ts"));
if (original) require.extensions[".ts"] = original;

const migration = read("supabase", "migrations", "20261217001700_connect_active_chat_notifications.sql");
const server = read("supabase", "migrations", "20261121100000_private_department_rooms.sql");
const bell = read("src", "app", "dashboard", "notifications", "bell.tsx");
const chime = read("src", "app", "dashboard", "notifications", "notification-chime.tsx");
const events = read("src", "app", "dashboard", "connect", "events", "route.ts");
const chat = read("src", "app", "dashboard", "connect", "chat-history.tsx");
const actions = read("src", "app", "dashboard", "connect", "actions.ts");

function eligibleRecipient(user, room, sender) {
  if (user.id === sender || !user.active || !user.verified || !user.joined) return false;
  if (room.kind === "general") return true;
  if (room.kind === "dm") return room.participants.includes(user.id);
  if (room.kind === "department") return ["ceo", "admin"].includes(user.role)
    || (["hod", "staff"].includes(user.role) && user.departments.includes(room.department));
  return false;
}

test("Notification recipients follow General, current department, and DM access", () => {
  const sender = { id: "sender", role: "staff", active: true, verified: true, joined: true, departments: ["design"] };
  const sameDepartmentEmployee = { ...sender, id: "employee", role: "staff" };
  const sameDepartmentHod = { ...sender, id: "hod", role: "hod" };
  const otherDepartment = { ...sender, id: "other", role: "staff", departments: ["sales"] };
  const admin = { ...sender, id: "admin", role: "admin", departments: [] };
  const inactive = { ...sameDepartmentEmployee, id: "inactive", active: false };
  const general = { kind: "general" };
  assert.deepEqual([sender, sameDepartmentEmployee, sameDepartmentHod, otherDepartment, admin, inactive]
    .filter(user => eligibleRecipient(user, general, sender.id)).map(user => user.id).sort(), ["admin", "employee", "hod", "other"]);
  const department = { kind: "department", department: "design" };
  assert.deepEqual([sender, sameDepartmentEmployee, sameDepartmentHod, otherDepartment, admin, inactive]
    .filter(user => eligibleRecipient(user, department, sender.id)).map(user => user.id).sort(), ["admin", "employee", "hod"]);
  const dm = { kind: "dm", participants: [sender.id, "recipient"] };
  const recipient = { ...sender, id: "recipient", role: "staff", departments: [] };
  const outsider = { ...sender, id: "outsider" };
  assert.equal(eligibleRecipient(recipient, dm, sender.id), true);
  assert.equal(eligibleRecipient(outsider, dm, sender.id), false);
  assert.equal(eligibleRecipient(sender, dm, sender.id), false);
});

test("Installed room trigger scopes notifications through current Connect access and deduplicates", () => {
  assert.match(server, /create or replace function eba_private\.notify_connect_message\(\)/);
  assert.match(server, /p\.user_id<>new\.sender_id[\s\S]*?connect_user_can_read\(p\.user_id,new\.conversation_id\)/);
  assert.match(server, /on conflict\(recipient_id,message_id\) do nothing/);
  assert.match(server, /notify_connect_mentions[\s\S]*?on conflict\(recipient_id,message_id\)/);
  assert.match(migration, /connect_user_can_read\(p\.user_id, new\.conversation_id\)/);
  assert.match(migration, /not eba_private\.connect_user_is_viewing\(p\.user_id, new\.conversation_id\)/);
  assert.match(migration, /on conflict\(recipient_id, message_id\) do nothing/);
  assert.match(migration, /join public\.staff_department_assignments|connect_user_can_read/);
  assert.match(migration, /revoke all on public\.connect_active_views from public, anon, authenticated, service_role/);
});

test("Currently viewed chat is marked read and does not create an unread alert or repeat a sound", () => {
  assert.match(migration, /insert into public\.connect_message_reads\(user_id, message_id\)/);
  assert.match(migration, /last_active_at > statement_timestamp\(\) - interval '45 seconds'[\s\S]*?connect_user_can_read\(v\.user_id, new\.conversation_id\)/);
  assert.match(actions, /client\.rpc\("connect_set_active_chat"/);
  assert.match(chat, /new EventSource/);
  // Sound deduplication now shares a per-account high-water mark across tabs.
  assert.match(chime, /eba-notification-last-sound:/);
  assert.match(chime, /if\(latestUnreadId<=shared\)return;/);
  assert.match(chime, /localStorage\.setItem\(key,String\(latestUnreadId\)\)/);
  assert.match(chime, /locks\.request\("eba-hub-notification-sound",playOnce\)/);
  assert.equal(isActivelyViewingNotifiedConversation("room-a", "room-a", true, true), true);
  assert.equal(isActivelyViewingNotifiedConversation("room-a", "room-b", true, true), false);
  assert.equal(isActivelyViewingNotifiedConversation("room-a", "room-a", false, true), false);
  assert.equal(isActivelyViewingNotifiedConversation("room-a", "room-a", true, false), false);
  assert.equal(hasUnviewedNotification([{ conversationId: "room-a" }], "room-a", true, true), false);
  assert.equal(hasUnviewedNotification([{ conversationId: "room-a" }, { conversationId: null }], "room-a", true, true), true);
});

test("Bell and conversation views recover through realtime reconnect and polling", () => {
  assert.match(events, /channel\.on\("postgres_changes"[\s\S]*hub_notifications/);
  assert.match(events, /channel\.on\("postgres_changes"[\s\S]*connect_messages/);
  assert.match(read("src", "app", "dashboard", "notifications", "controls.tsx"), /setInterval\(\(\)=>poll\(\),20000\)/);
  assert.match(read("src", "app", "dashboard", "notifications", "controls.tsx"), /source\.addEventListener\("error", onError\)/);
  assert.match(chat, /setInterval\(\(\) => poll\(\), 20000\)/);
  assert.match(bell, /unreadNotifications/);
  assert.match(chat, /event\?\.data === "ready"/);
});

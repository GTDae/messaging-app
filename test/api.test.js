// These tests need the local PostgreSQL server. They make a database of
// their own, apply the migrations to it, and drop it afterwards.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import pg from "pg";
import "dotenv/config";
import { createApp } from "../app.js";
import { createPrisma } from "../lib/prisma.js";

const NAME = "messaging_app_test";
const real = new URL(process.env.DATABASE_URL);
const adminUrl = Object.assign(new URL(real), { pathname: "/postgres" }).href;
const testUrl = Object.assign(new URL(real), { pathname: `/${NAME}` }).href;
const SECRET = "test-only-secret-that-is-long-enough-to-pass";
const PASSWORD = "correct horse battery";

async function admin(sql) {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

let prisma;
let server;
let base;
let clock;
const serverErrors = [];

before(async () => {
  await admin(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${NAME}`);
  execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: testUrl }, stdio: "pipe" });
  prisma = createPrisma(testUrl);
  const app = createApp({ prisma, jwtSecret: SECRET, saltRounds: 4, now: () => new Date(clock), log: (error) => serverErrors.push(error) });
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.close();
  server.closeAllConnections();
  await prisma.$disconnect();
  await admin(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
});

beforeEach(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE "User", "Message" RESTART IDENTITY CASCADE');
  clock = Date.parse("2026-12-04T10:00:00Z");
  serverErrors.length = 0;
});

async function call(method, path, { token, body } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
const minutes = (n) => (clock += n * 60_000);

// Signs someone up and returns a small client that sends their token.
async function person(username) {
  const { body } = await call("POST", "/api/auth/sign-up", { body: { username, password: PASSWORD } });
  const token = body.token;
  return {
    id: body.user.id,
    token,
    get: (path) => call("GET", path, { token }),
    post: (path, data) => call("POST", path, { token, body: data }),
    patch: (path, data) => call("PATCH", path, { token, body: data }),
    say: (to, text) => call("POST", `/api/messages/${to.id}`, { token, body: { body: text } }),
  };
}

// ----- accounts -----

test("signing up returns a token and a profile, and never the password", async () => {
  const { status, body } = await call("POST", "/api/auth/sign-up", { body: { username: "naledi", password: PASSWORD } });
  assert.equal(status, 201);
  assert.equal(body.token.split(".").length, 3);
  assert.deepEqual(body.user, { id: 1, username: "naledi", displayName: "naledi", bio: "", color: "green", createdAt: "2026-12-04T10:00:00.000Z", online: true });
  const stored = await prisma.user.findUnique({ where: { id: 1 } });
  assert.notEqual(stored.passwordHash, PASSWORD);
  assert.ok(!JSON.stringify(body).includes(stored.passwordHash));
});

test("a bad sign up names each field that is wrong", async () => {
  const { status, body } = await call("POST", "/api/auth/sign-up", { body: { username: "a b", password: "short" } });
  assert.equal(status, 400);
  assert.deepEqual(body.details.map((detail) => detail.field), ["username", "password"]);
  assert.equal(await prisma.user.count(), 0);
});

test("a username can be taken only once, whatever its capitals", async () => {
  await person("Naledi");
  const { status, body } = await call("POST", "/api/auth/sign-up", { body: { username: "naledi", password: PASSWORD } });
  assert.equal(status, 409);
  assert.equal(body.error, "That username is taken");
});

test("logging in works with the right password, in any capitals of the username", async () => {
  await person("Naledi");
  const good = await call("POST", "/api/auth/log-in", { body: { username: "naledi", password: PASSWORD } });
  assert.equal(good.status, 200);
  assert.equal((await call("GET", "/api/me", { token: good.body.token })).body.user.username, "Naledi");
});

test("a wrong password and an unknown username get the same answer", async () => {
  await person("naledi");
  const wrongPassword = await call("POST", "/api/auth/log-in", { body: { username: "naledi", password: "not the password" } });
  const noSuchUser = await call("POST", "/api/auth/log-in", { body: { username: "nobody", password: PASSWORD } });
  assert.equal(wrongPassword.status, 401);
  assert.deepEqual(wrongPassword.body, noSuchUser.body);
});

test("everything but signing up and logging in needs a token", async () => {
  for (const [method, path] of [["GET", "/api/me"], ["PATCH", "/api/me"], ["GET", "/api/users"], ["GET", "/api/users/1"], ["GET", "/api/conversations"], ["GET", "/api/messages/1"], ["POST", "/api/messages/1"]]) {
    assert.equal((await call(method, path)).status, 401, `${method} ${path}`);
  }
  assert.equal((await call("GET", "/api/me", { token: "not.a.token" })).status, 401);
});

test("a token for a deleted account is worth nothing", async () => {
  const naledi = await person("naledi");
  await prisma.user.delete({ where: { id: naledi.id } });
  assert.equal((await naledi.get("/api/me")).status, 401);
});

// ----- profiles -----

test("a user can change their display name, bio and colour", async () => {
  const naledi = await person("naledi");
  const { status, body } = await naledi.patch("/api/me", { displayName: "  Naledi   M ", bio: " Weekend hiker. ", color: "pink" });
  assert.equal(status, 200);
  assert.equal(body.user.displayName, "Naledi M");
  assert.equal(body.user.bio, "Weekend hiker.");
  assert.equal(body.user.color, "pink");
  assert.equal((await naledi.get("/api/me")).body.user.displayName, "Naledi M");
});

test("a profile change can be one field, and leaves the others alone", async () => {
  const naledi = await person("naledi");
  await naledi.patch("/api/me", { bio: "First" });
  const { body } = await naledi.patch("/api/me", { color: "blue" });
  assert.equal(body.user.bio, "First");
  assert.equal(body.user.color, "blue");
});

test("bad profile fields are refused and nothing is saved", async () => {
  const naledi = await person("naledi");
  const { status, body } = await naledi.patch("/api/me", { displayName: "", bio: "x".repeat(301), color: "#ff0000" });
  assert.equal(status, 400);
  assert.deepEqual(body.details.map((detail) => detail.field), ["displayName", "bio", "color"]);
  assert.equal((await naledi.get("/api/me")).body.user.displayName, "naledi");
});

test("fields that are not part of the profile are ignored", async () => {
  const naledi = await person("naledi");
  await naledi.patch("/api/me", { username: "admin", id: 99, passwordHash: "x", displayName: "Naledi" });
  const stored = await prisma.user.findUnique({ where: { id: naledi.id } });
  assert.equal(stored.username, "naledi");
  assert.notEqual(stored.passwordHash, "x");
});

test("anyone logged in can see a profile, and a missing one is a 404", async () => {
  const naledi = await person("naledi");
  const thabo = await person("thabo");
  await naledi.patch("/api/me", { bio: "Hiker" });
  assert.equal((await thabo.get(`/api/users/${naledi.id}`)).body.user.bio, "Hiker");
  assert.equal((await thabo.get("/api/users/999")).status, 404);
  assert.equal((await thabo.get("/api/users/abc")).status, 404);
});

// ----- the people list and who is online -----

test("the people list is everyone but me, and can be searched by either name", async () => {
  const naledi = await person("naledi");
  const thabo = await person("thabo");
  await person("sipho");
  await thabo.patch("/api/me", { displayName: "Braai Master" });
  assert.deepEqual((await naledi.get("/api/users")).body.users.map((user) => user.username), ["thabo", "sipho"]);
  assert.deepEqual((await naledi.get("/api/users?search=BRAAI")).body.users.map((user) => user.username), ["thabo"]);
  assert.deepEqual((await naledi.get("/api/users?search=sip")).body.users.map((user) => user.username), ["sipho"]);
  assert.deepEqual((await naledi.get("/api/users?search=zzz")).body.users, []);
});

test("someone is online for two minutes after their last request, and online people are listed first", async () => {
  const naledi = await person("naledi");
  const anele = await person("anele");
  const thabo = await person("thabo");
  minutes(3);
  await thabo.get("/api/me"); // thabo is active, anele is not
  const { users } = (await naledi.get("/api/users")).body;
  assert.deepEqual(users.map((user) => [user.username, user.online]), [["thabo", true], ["anele", false]]);
  assert.equal(anele.id, 2);
});

// ----- messages -----

test("a message goes from the sender to one other person", async () => {
  const naledi = await person("naledi");
  const thabo = await person("thabo");
  const { status, body } = await naledi.say(thabo, "  Howzit  ");
  assert.equal(status, 201);
  assert.deepEqual(body.message, { id: 1, body: "Howzit", createdAt: "2026-12-04T10:00:00.000Z", mine: true, read: false });
  const stored = await prisma.message.findUnique({ where: { id: 1 } });
  assert.deepEqual([stored.senderId, stored.recipientId], [naledi.id, thabo.id]);
});

test("the sender is the token's owner, whatever the request says", async () => {
  const naledi = await person("naledi");
  const thabo = await person("thabo");
  const sipho = await person("sipho");
  await naledi.post(`/api/messages/${thabo.id}`, { body: "Hello", senderId: sipho.id, sender: sipho.id });
  assert.equal((await prisma.message.findFirst()).senderId, naledi.id);
});

test("bad messages are refused: empty, too long, to yourself, to nobody", async () => {
  const naledi = await person("naledi");
  const thabo = await person("thabo");
  assert.equal((await naledi.say(thabo, "   ")).status, 400);
  assert.equal((await naledi.say(thabo, "x".repeat(2001))).status, 400);
  assert.equal((await naledi.post(`/api/messages/${thabo.id}`, { body: 5 })).status, 400);
  assert.equal((await naledi.say(naledi, "Note to self")).status, 400);
  assert.equal((await naledi.say({ id: 999 }, "Anyone?")).status, 404);
  assert.equal((await naledi.post(`/api/messages/${thabo.id}`, "{bad json")).body.error, "That is not valid JSON");
  assert.equal(await prisma.message.count(), 0);
});

test("a conversation is every message between two people, oldest first, seen from each side", async () => {
  const naledi = await person("naledi");
  const thabo = await person("thabo");
  await naledi.say(thabo, "Saturday?");
  minutes(1);
  await thabo.say(naledi, "Yes");
  const hers = (await naledi.get(`/api/messages/${thabo.id}`)).body;
  assert.equal(hers.user.username, "thabo");
  assert.deepEqual(hers.messages.map((message) => [message.body, message.mine]), [["Saturday?", true], ["Yes", false]]);
  const his = (await thabo.get(`/api/messages/${naledi.id}`)).body;
  assert.deepEqual(his.messages.map((message) => [message.body, message.mine]), [["Saturday?", false], ["Yes", true]]);
});

test("nobody else can read a conversation", async () => {
  const naledi = await person("naledi");
  const thabo = await person("thabo");
  const sipho = await person("sipho");
  await naledi.say(thabo, "Just between us");
  assert.deepEqual((await sipho.get(`/api/messages/${naledi.id}`)).body.messages, []);
  assert.deepEqual((await sipho.get(`/api/messages/${thabo.id}`)).body.messages, []);
  assert.deepEqual((await sipho.get("/api/conversations")).body.conversations, []);
});

test("after= returns only newer messages, which is how the page polls", async () => {
  const naledi = await person("naledi");
  const thabo = await person("thabo");
  await naledi.say(thabo, "One");
  await naledi.say(thabo, "Two");
  assert.deepEqual((await thabo.get(`/api/messages/${naledi.id}?after=2`)).body.messages, []);
  await naledi.say(thabo, "Three");
  assert.deepEqual((await thabo.get(`/api/messages/${naledi.id}?after=2`)).body.messages.map((message) => message.body), ["Three"]);
  assert.equal((await thabo.get(`/api/messages/${naledi.id}?after=abc`)).body.messages.length, 3);
});

test("opening a conversation marks their messages read, and tells the sender", async () => {
  const naledi = await person("naledi");
  const thabo = await person("thabo");
  await naledi.say(thabo, "One");
  await naledi.say(thabo, "Two");
  assert.equal((await naledi.get(`/api/messages/${thabo.id}`)).body.lastReadId, null); // her own reading marks nothing of hers
  assert.equal((await thabo.get("/api/conversations")).body.conversations[0].unread, 2);
  await thabo.get(`/api/messages/${naledi.id}`);
  assert.equal((await thabo.get("/api/conversations")).body.conversations[0].unread, 0);
  const hers = (await naledi.get(`/api/messages/${thabo.id}`)).body;
  assert.equal(hers.lastReadId, 2);
  assert.deepEqual(hers.messages.map((message) => message.read), [true, true]);
});

test("the conversation list has one row a person, newest first, with the last message and unread count", async () => {
  const naledi = await person("naledi");
  const thabo = await person("thabo");
  const sipho = await person("sipho");
  await person("anele"); // never messages anyone
  await thabo.say(naledi, "Old news");
  minutes(1);
  await naledi.say(sipho, "Hello Sipho");
  minutes(1);
  await sipho.say(naledi, "Hello back");
  await sipho.say(naledi, "Are you there?");
  const { conversations } = (await naledi.get("/api/conversations")).body;
  assert.deepEqual(
    conversations.map((row) => [row.user.username, row.last.body, row.last.mine, row.unread]),
    [["sipho", "Are you there?", false, 2], ["thabo", "Old news", false, 1]],
  );
  assert.deepEqual(serverErrors, []);
});

// ----- the page -----

test("the page is served, and unknown API addresses get JSON", async () => {
  const page = await fetch(base + "/");
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type"), /html/);
  const naledi = await person("naledi");
  assert.deepEqual((await naledi.get("/api/nope")).body, { error: "Not found" });
});

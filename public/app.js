// The whole front end. Routes live in the hash:
//   #/            my conversations        #/people        everyone else
//   #/chat/7      messages with user 7    #/people/7      user 7's profile
//   #/profile     edit my own profile     #/log-in  #/sign-up
import { api, avatar, errorBox, h, onSubmit, presence, session, time } from "./lib.js";

const main = document.querySelector("#main");
const nav = document.querySelector("#nav");
let me = null;
// Each view gets a signal that is aborted when the next view replaces it,
// which stops its polling.
let leaveView = new AbortController();

// A REST API cannot push, so the page asks again every few seconds.
function poll(work, everyMs, signal) {
  const timer = setInterval(async () => {
    if (document.hidden) return;
    try {
      await work();
    } catch (error) {
      if (error.status === 401) route();
    }
  }, everyMs);
  signal.addEventListener("abort", () => clearInterval(timer));
}

function show(title, ...content) {
  document.title = `${title} | Stoep`;
  const heading = h("h1", { tabindex: "-1" }, title);
  main.replaceChildren(heading, ...content);
  heading.focus();
  return heading;
}

function drawNav() {
  if (!me) {
    nav.replaceChildren(h("a", { href: "#/log-in" }, "Log in"), h("a", { href: "#/sign-up" }, "Sign up"));
    return;
  }
  nav.replaceChildren(
    h("a", { href: "#/" }, "Chats"),
    h("a", { href: "#/people" }, "People"),
    h("a", { href: "#/profile" }, "Profile"),
    h("span", { class: "who" }, me.displayName),
    h(
      "button",
      {
        type: "button",
        class: "plain",
        onclick: () => {
          session.clear();
          me = null;
          location.hash = "#/log-in";
        },
      },
      "Log out",
    ),
  );
}

// ----- accounts -----

function accountView(mode) {
  const signingUp = mode === "sign-up";
  show(
    signingUp ? "Sign up" : "Log in",
    h(
      "form",
      {
        class: "form",
        onsubmit: onSubmit(async (fields) => {
          const result = await api("POST", `/auth/${mode}`, fields);
          session.save(result.token);
          me = result.user;
          location.hash = signingUp ? "#/profile" : "#/";
        }),
      },
      h("label", { for: "username" }, "Username"),
      h("input", { id: "username", name: "username", required: true, autocomplete: "username", autocapitalize: "none", spellcheck: false, "aria-describedby": signingUp ? "username-hint" : null }),
      signingUp ? h("p", { class: "hint", id: "username-hint" }, "3 to 30 letters, numbers or underscores.") : null,
      h("label", { for: "password" }, "Password"),
      h("input", { id: "password", name: "password", type: "password", required: true, autocomplete: signingUp ? "new-password" : "current-password", "aria-describedby": signingUp ? "password-hint" : null }),
      signingUp ? h("p", { class: "hint", id: "password-hint" }, "At least 8 characters.") : null,
      h("button", { type: "submit", class: "button" }, signingUp ? "Sign up" : "Log in"),
    ),
    h("p", {}, signingUp ? ["Already have an account? ", h("a", { href: "#/log-in" }, "Log in")] : ["New here? ", h("a", { href: "#/sign-up" }, "Sign up")]),
  );
}

// ----- my conversations -----

async function chatsView(signal) {
  const list = h("ul", { class: "rows" });
  const empty = h("p", {}, "No conversations yet. ", h("a", { href: "#/people" }, "Find someone to message"), ".");
  const draw = ({ conversations }) => {
    empty.hidden = conversations.length > 0;
    list.replaceChildren(
      ...conversations.map(({ user, last, unread }) =>
        h(
          "li",
          {},
          h(
            "a",
            { class: "row", href: `#/chat/${user.id}` },
            avatar(user),
            h("span", { class: "row-text" }, h("span", { class: "row-name" }, user.displayName, unread ? h("span", { class: "badge" }, `${unread} new`) : null), h("span", { class: "row-sub" }, last.mine ? "You: " : "", last.body)),
            h("span", { class: "row-end" }, time(last.createdAt)),
          ),
        ),
      ),
    );
  };
  const first = await api("GET", "/conversations");
  if (signal.aborted) return;
  draw(first);
  show("Chats", empty, list);
  poll(async () => draw(await api("GET", "/conversations")), 5000, signal);
}

// ----- everyone else -----

async function peopleView(signal) {
  const list = h("ul", { class: "rows" });
  const count = h("p", { class: "hint", role: "status" });
  const load = async (search = "") => {
    const { users } = await api("GET", `/users?search=${encodeURIComponent(search)}`);
    if (signal.aborted) return;
    count.textContent = users.length === 1 ? "1 person" : `${users.length} people`;
    list.replaceChildren(
      ...users.map((user) =>
        h(
          "li",
          { class: "row" },
          avatar(user),
          h("span", { class: "row-text" }, h("a", { class: "row-name", href: `#/people/${user.id}` }, user.displayName), h("span", { class: "row-sub" }, `@${user.username} · `, presence(user))),
          h("a", { class: "button small", href: `#/chat/${user.id}` }, "Message", h("span", { class: "visually-hidden" }, ` ${user.displayName}`)),
        ),
      ),
    );
  };
  let waiting;
  await load();
  show(
    "People",
    h("div", { class: "form" }, h("label", { for: "search" }, "Search by name"), h("input", { id: "search", type: "search", oninput: (event) => { clearTimeout(waiting); waiting = setTimeout(() => load(event.target.value), 250); } })),
    count,
    list,
  );
}

async function personView(id) {
  const { user } = await api("GET", `/users/${id}`);
  const mine = user.id === me.id;
  show(
    user.displayName,
    h(
      "div",
      { class: "profile-card" },
      avatar(user, "large"),
      h("div", {}, h("p", { class: "row-sub" }, `@${user.username} · `, presence(user)), user.bio ? h("p", { class: "bio" }, user.bio) : h("p", { class: "hint" }, "No bio yet."), h("p", { class: "hint" }, "Joined ", time(user.createdAt, "date"))),
    ),
    h("p", {}, mine ? h("a", { class: "button", href: "#/profile" }, "Edit my profile") : h("a", { class: "button", href: `#/chat/${user.id}` }, `Message ${user.displayName}`)),
  );
}

// ----- my profile -----

const COLORS = ["green", "blue", "pink", "orange", "purple", "grey"];

function profileView() {
  const saved = h("p", { class: "saved", role: "status" });
  show(
    "Your profile",
    h(
      "form",
      {
        class: "form",
        onsubmit: onSubmit(async (fields) => {
          saved.textContent = "";
          me = (await api("PATCH", "/me", fields)).user;
          drawNav();
          saved.textContent = "Saved.";
        }),
      },
      h("p", { class: "hint" }, `Your username is @${me.username}. It cannot be changed.`),
      h("label", { for: "displayName" }, "Display name"),
      h("input", { id: "displayName", name: "displayName", required: true, maxLength: 40, value: me.displayName, autocomplete: "nickname" }),
      h("label", { for: "bio" }, "Bio"),
      h("textarea", { id: "bio", name: "bio", rows: 3, maxLength: 300 }, me.bio),
      h(
        "fieldset",
        {},
        h("legend", {}, "Colour"),
        h("div", { class: "swatches" }, COLORS.map((color) => h("label", { class: "swatch" }, h("input", { type: "radio", name: "color", value: color, checked: me.color === color }), h("span", { class: `avatar color-${color}`, "aria-hidden": "true" }), color[0].toUpperCase() + color.slice(1)))),
      ),
      h("button", { type: "submit", class: "button" }, "Save profile"),
      saved,
    ),
    h("p", {}, h("a", { href: `#/people/${me.id}` }, "See your profile as others do")),
  );
}

// ----- one conversation -----

async function chatView(id, signal) {
  const first = await api("GET", `/messages/${id}`);
  if (signal.aborted) return;
  const other = first.user;
  let lastId = 0;
  const list = h("ol", { class: "messages" });
  const thread = h("div", { class: "thread", role: "log", tabindex: "0", "aria-label": `Messages with ${other.displayName}` }, list);
  const empty = h("p", { class: "hint" }, `No messages yet. Say hello to ${other.displayName}.`);
  const atBottom = () => thread.scrollHeight - thread.scrollTop - thread.clientHeight < 40;
  const toBottom = () => (thread.scrollTop = thread.scrollHeight);

  function add(messages, lastReadId) {
    for (const message of messages) {
      if (message.id <= lastId) continue;
      lastId = message.id;
      list.append(
        h(
          "li",
          { class: message.mine ? "mine" : "theirs", "data-id": message.id },
          h("span", { class: "visually-hidden" }, message.mine ? "You: " : `${other.displayName}: `),
          h("p", { class: "bubble" }, message.body),
          h("span", { class: "meta" }, time(message.createdAt), message.mine ? h("span", { class: "receipt" }, message.read ? " · Read" : " · Sent") : null),
        ),
      );
    }
    // Messages of mine they have read since the last poll.
    for (const item of list.querySelectorAll("li.mine")) {
      if (lastReadId !== null && Number(item.dataset.id) <= lastReadId) item.querySelector(".receipt").textContent = " · Read";
    }
    empty.hidden = list.children.length > 0;
  }

  const input = h("textarea", {
    id: "message",
    name: "body",
    rows: 2,
    maxLength: 2000,
    required: true,
    // Enter sends. Shift and Enter makes a new line.
    onkeydown: (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        event.target.form.requestSubmit();
      }
    },
  });
  const form = h(
    "form",
    {
      class: "composer",
      onsubmit: onSubmit(async (fields) => {
        const { message } = await api("POST", `/messages/${other.id}`, fields);
        add([message], null);
        input.value = "";
        toBottom();
        input.focus();
      }),
    },
    h("label", { for: "message" }, `Message ${other.displayName}`),
    h("div", { class: "composer-row" }, input, h("button", { type: "submit", class: "button" }, "Send")),
    h("p", { class: "hint" }, "Enter sends. Shift and Enter starts a new line."),
  );

  add(first.messages, first.lastReadId);
  show(
    other.displayName,
    h("p", { class: "row-sub" }, h("a", { href: `#/people/${other.id}` }, `@${other.username}`), " · ", presence(other)),
    empty,
    thread,
    form,
  );
  toBottom();
  input.focus({ preventScroll: true });

  poll(
    async () => {
      const wasAtBottom = atBottom();
      const next = await api("GET", `/messages/${other.id}?after=${lastId}`);
      add(next.messages, next.lastReadId);
      if (wasAtBottom) toBottom();
    },
    3000,
    signal,
  );
}

// ----- routing -----

async function route() {
  leaveView.abort();
  leaveView = new AbortController();
  const { signal } = leaveView;
  const [, name, id] = location.hash.replace(/^#/, "").split("/");

  if (session.token && !me) {
    try {
      me = (await api("GET", "/me")).user;
    } catch {
      me = null;
    }
  }
  if (!session.token) me = null;
  drawNav();

  const open = name === "log-in" || name === "sign-up";
  if (!me && !open) return void (location.hash = "#/log-in");
  if (me && open) return void (location.hash = "#/");

  try {
    if (open) accountView(name);
    else if (!name) await chatsView(signal);
    else if (name === "people" && !id) await peopleView(signal);
    else if (name === "people") await personView(id);
    else if (name === "chat" && id) await chatView(id, signal);
    else if (name === "profile") profileView();
    else show("Page not found", h("p", {}, h("a", { href: "#/" }, "Back to your chats")));
  } catch (error) {
    if (error.status === 401) return void (location.hash = "#/log-in");
    if (error.status === 404) show("Not found", h("p", {}, "That person does not exist. ", h("a", { href: "#/people" }, "See everyone")));
    else show("Something went wrong", errorBox(error));
  }
}

window.addEventListener("hashchange", route);
route();

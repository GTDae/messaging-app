// Shared helpers: talking to the API, and building the page.
const TOKEN_KEY = "stoep-token";

// The token from logging in is kept in localStorage and sent in the
// Authorization header of every request.
export const session = {
  get token() {
    return localStorage.getItem(TOKEN_KEY);
  },
  save(token) {
    localStorage.setItem(TOKEN_KEY, token);
  },
  // Logging out with tokens is just forgetting the token.
  clear() {
    localStorage.removeItem(TOKEN_KEY);
  },
};

export class ApiError extends Error {
  constructor(status, message, details = []) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// One function for every request. Resolves with the parsed JSON, or throws
// an ApiError carrying the API's own message.
export async function api(method, path, body) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(session.token ? { Authorization: `Bearer ${session.token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "The server could not be reached. Try again in a moment.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    // A token the server no longer accepts is thrown away.
    if (response.status === 401 && session.token && !path.startsWith("/auth/")) session.clear();
    throw new ApiError(response.status, data?.error ?? "Something went wrong.", data?.details);
  }
  return data;
}

// Builds an element. Text always goes in as text, never as HTML, so nothing
// a user wrote can turn into markup.
export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") element.className = value;
    else if (key.startsWith("on")) element.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key in element && key !== "list" && key !== "form") element[key] = value;
    else element.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    element.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return element;
}

const timeFormat = new Intl.DateTimeFormat("en-ZA", { timeStyle: "short" });
const dateTimeFormat = new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short" });
const dateFormat = new Intl.DateTimeFormat("en-ZA", { dateStyle: "long" });

// Today's messages show a time. Older ones show the date too.
export function time(iso, style = "auto") {
  const date = new Date(iso);
  const today = date.toDateString() === new Date().toDateString();
  const format = style === "date" ? dateFormat : today ? timeFormat : dateTimeFormat;
  return h("time", { dateTime: date.toISOString() }, format.format(date));
}

// A coloured circle with the first letter of the name. Decoration only:
// the name is always written next to it.
export const avatar = (user, size = "") => h("span", { class: `avatar color-${user.color} ${size}`, "aria-hidden": "true" }, [...user.displayName][0].toUpperCase());

// Not colour alone: the word is there too.
export const presence = (user) => h("span", { class: user.online ? "presence online" : "presence" }, user.online ? "Online" : "Offline");

// What to show when a request fails: the message, plus each field's problem.
export function errorBox(error) {
  const details = error.details?.length ? h("ul", {}, error.details.map((detail) => h("li", {}, detail.message))) : null;
  return h("div", { class: "errors", role: "alert" }, h("p", {}, error.message), details);
}

// Reads a form's fields into an object, and runs the work with the button
// disabled so a double click cannot send twice.
export function onSubmit(work) {
  return async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button[type=submit]");
    form.querySelector(".errors")?.remove();
    button.disabled = true;
    try {
      await work(Object.fromEntries(new FormData(form)), form);
    } catch (error) {
      form.prepend(errorBox(error));
    } finally {
      button.disabled = false;
    }
  };
}

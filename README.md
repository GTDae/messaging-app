# Stoep

A messaging app, built for
[The Odin Project](https://www.theodinproject.com/lessons/nodejs-messaging-app).
Make an account, set up a profile, and send messages to other people.

![A conversation between two people in the Stoep messaging app](docs/screenshot.jpg)

## What it does

- **Accounts.** Sign up and log in. The login is a JSON Web Token, kept in
  localStorage and sent in the `Authorization` header.
- **Messages.** One to one conversations. Your chats list shows the last
  message from each person and how many you have not read. Your own
  messages show Sent, then Read once the other person has opened them.
- **Profiles.** A display name, a bio and a colour, which you can change.
  Anyone logged in can see anyone's profile.
- **Extra credit: who is online.** The People list shows who has been
  active in the last two minutes, and lists them first.

Group chats and images in chat are not built.

## No real time

A REST API only answers when asked, so it cannot push a new message to the
page. The page asks again instead: every three seconds in an open
conversation (`GET /api/messages/:userId?after=<last id>`, which returns
only newer messages) and every five seconds on the chats list.

## The API

Everything except signing up and logging in needs a token.

| Verb and address | What |
| --- | --- |
| `POST /api/auth/sign-up` | Make an account, get a token |
| `POST /api/auth/log-in` | Swap a username and password for a token |
| `GET /api/me` | My own profile |
| `PATCH /api/me` | Change any of `displayName`, `bio`, `color` |
| `GET /api/users?search=` | Everyone else, people online first |
| `GET /api/users/:userId` | One person's profile |
| `GET /api/conversations` | One row for each person I have exchanged messages with |
| `GET /api/messages/:userId` | The messages between me and that person. Marks theirs as read |
| `POST /api/messages/:userId` | Send that person a message: `{ "body" }` |

### Design decisions

- **A conversation is not stored.** It is every message between the same
  two people, so there is nothing to create before the first message.
- **The sender is always the token's owner.** It is never read from the
  request, so nobody can send as someone else.
- **Only the two people in a conversation can read it.** The query is
  always "between me and them".
- **Usernames ignore capitals,** so Naledi and naledi cannot both exist.
- **Message text goes on the page as text,** so nothing a user writes can
  become markup.

## Running it

It needs a PostgreSQL server.

```sh
npm install                  # also generates the Prisma client
createdb messaging_app
cp .env.sample .env          # then fill it in
npx prisma migrate deploy
npm run seed                 # optional: three made up people
npm run dev                  # http://localhost:3000
npm test                     # 23 tests, in a database of their own
```

Built with Express 5, Prisma 7, PostgreSQL, bcryptjs and jsonwebtoken. The
page is plain HTML, CSS and JavaScript, served by the same Express app.

Not deployed yet.

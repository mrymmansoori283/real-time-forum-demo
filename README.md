# The Daily Pages (Real-Time Forum)

A single-page forum that looks like a notebook. You open the cover, log in, and the book swings open to reveal your
pages: posts, groups, stories and live private chat.

Built with **Go** (server + WebSockets), **SQLite**, and **vanilla JavaScript / CSS**. No frontend framework.

## Features

- **Accounts:** register (nickname, age, gender, first and last name, e-mail, password) and log in with a nickname or an e-mail. Passwords are hashed with bcrypt; sessions use a cookie.
- **Posts and comments:** posts with categories and up to 4 images, comments, edit and delete your own, reactions, category filter, "load more" paging.
- **Groups:** create a group, request to join (the admin approves or rejects), add or remove members, live group chat.
- **Private chat (real time):** online / offline status, unread badges, typing indicator, history with infinite scroll, image messages, delete for me / for everyone, and emoji reactions.
- **Stories:** 24-hour image stories with captions, a viewer, and a "seen by" list for the owner. Expired stories (and their files) are removed automatically.
- **Profiles:** profile picture, your stories and posts.
- **Themes:** Original, Dark Mode (midnight navy and blush palette) and Custom colors with color pickers, saved in the browser. Open the gear button at the top right.
- **Responsive:** works from desktop down to small phones (one page at a time, with a bottom tab bar).
- **Custom look:** reaction emojis, edit / delete icons and the confirm boxes are SVG files and styled dialogs that match the book.

## Tech stack

| Part | Technology |
|---|---|
| Server | Go (`net/http`) |
| Real time | WebSockets (`gorilla/websocket`) |
| Database | SQLite (`mattn/go-sqlite3`, needs cgo) |
| Passwords / ids | `golang.org/x/crypto` (bcrypt), `google/uuid` |
| Frontend | One HTML page, vanilla JS modules, CSS |

## Run it

### Requirements
- Go 1.26 or newer
- A C compiler (`gcc`) because `go-sqlite3` uses cgo

### Start
```bash
go run .
```
Then open **http://localhost:8080**. The database file `forum.db` and the `uploads/` folder are created on first start.

### With Docker
```bash
docker compose -f docker/docker-compose.yml up --build
```
Open http://localhost:8080. Data (`forum.db` and `uploads/`) is kept in the `forum-data` volume.

## Project structure

```
main.go            server start and all routes
db/                connection, schema.sql, queries
handlers/          HTTP handlers (auth, posts, comments, groups, chat, stories, uploads, reactions)
middleware/        session check used by every protected route
ws/                WebSocket hub, events, typing, notifications, group chat
media/             upload folder helper
static/            the frontend
  index.html       the only page
  app.js           login, navigation, layout
  book.js          cover and page-turn animation
  chat.js          online users and private chat
  forum.js         posts, comments, groups
  groups.js        groups list in the side page
  stories.js       stories bar and viewer
  profile.js       profile page
  theme.js / .css  Original, Dark and Custom themes
  emoji.js         reaction pictures (SVG)
  icons.js         edit / delete icons (SVG)
  dialog.js / .css styled confirm and alert boxes
  emojis/          the 7 reaction SVG files
  icons/           edit.svg and delete.svg
docker/            Dockerfile, compose file, entrypoint
uploads/           user images (never served directly, only to logged-in users)
```

## Customize

- **Reaction pictures:** replace the files in `static/emojis/` (keep the same names: `like`, `love`, `laugh`, `blush`, `cry`, `angry`, `fire`). To add a new reaction, add it in `static/emoji.js` **and** in `allowedReactions` in `handlers/message_actions.go`.
- **Edit / delete icons:** replace `static/icons/edit.svg` and `static/icons/delete.svg`.
- **Colors:** the Dark palette lives at the top of `static/theme.css`.
- **Port:** the server listens on `:8080` (set in `main.go`).

> After changing a file in `static/`, hard-refresh (Ctrl+Shift+R). Bump the `?v=` number in `index.html` if the browser keeps an old copy.

## API overview

| Area | Routes |
|---|---|
| Auth | `POST /api/register`, `POST /api/login`, `POST /api/logout`, `GET /api/me`, `POST` / `DELETE /api/me/avatar` |
| Posts | `GET` / `POST /api/posts`, comments and reactions under `/api/posts/{id}/...`, `GET /api/categories` |
| Groups | `/api/groups`, `/api/groups/{id}`, join requests, members, group messages |
| Chat | `GET /api/users`, `GET /api/messages/{userId}`, `DELETE /api/messages/{id}?scope=me\|all`, `POST` / `DELETE /api/messages/{id}/reactions` |
| Stories | `GET` / `POST /api/stories`, `GET /api/stories/mine`, `POST /api/stories/{id}/view`, `GET /api/stories/{id}/views`, `DELETE /api/stories/{id}` |
| Uploads | `POST /api/upload`, `GET /uploads/{name}` (logged-in users only) |
| Real time | `GET /ws` (WebSocket: messages, status, typing, reactions, notifications, stories) |

Every route except register and login needs a valid session cookie.
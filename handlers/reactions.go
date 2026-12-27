package handlers

import (
	"context"
	"database/sql"
	"errors"
	"net/http"

	"real-time-forum/db"
	"real-time-forum/middleware"
	"real-time-forum/ws"
)

type reactionKind struct {
	table  string
	col    string
	parent string
	kind   string
}

var (
	postReactions    = reactionKind{table: "post_reactions", col: "post_id", parent: "posts", kind: "post"}
	commentReactions = reactionKind{table: "comment_reactions", col: "comment_id", parent: "comments", kind: "comment"}
)

func reactionData(ctx context.Context, k reactionKind, ids []int, me int) (counts map[int]map[string]int, mine map[int]string, err error) {
	counts = map[int]map[string]int{}
	mine = map[int]string{}
	if len(ids) == 0 {
		return counts, mine, nil
	}
	args := append([]any{me}, intArgs(ids)...)
	rows, err := db.DB.QueryContext(ctx, `
		SELECT `+k.col+`, emoji, COUNT(*), SUM(user_id = ?)
		FROM `+k.table+`
		WHERE `+k.col+` IN (`+placeholders(len(ids))+`)
		GROUP BY `+k.col+`, emoji`, args...)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id, n, my int
		var emoji string
		if err := rows.Scan(&id, &emoji, &n, &my); err != nil {
			return nil, nil, err
		}
		if counts[id] == nil {
			counts[id] = map[string]int{}
		}
		counts[id][emoji] = n
		if my > 0 {
			mine[id] = emoji
		}
	}
	return counts, mine, rows.Err()
}

func reactionAnswer(ctx context.Context, w http.ResponseWriter, k reactionKind, id, me int) {
	counts, mine, err := reactionData(ctx, k, []int{id}, me)
	if err != nil {
		serverError(w, "reactions: counts", err)
		return
	}
	c := counts[id]
	if c == nil {
		c = map[string]int{}
	}
	ws.Broadcast(ws.NewEvent("item_reactions", map[string]any{
		"kind": k.kind, "id": id, "actor_id": me, "reactions": c,
	}))
	writeJSON(w, http.StatusOK, map[string]any{"reactions": c, "my_reaction": mine[id]})
}

func itemExists(ctx context.Context, k reactionKind, id int) (bool, error) {
	var one int
	err := db.DB.QueryRowContext(ctx, `SELECT 1 FROM `+k.parent+` WHERE id = ?`, id).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

func addReaction(k reactionKind) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		me := middleware.UserID(r)
		id, ok := pathInt(w, r, "id")
		if !ok {
			return
		}
		var req reactionRequest
		if !decodeJSON(w, r, &req) {
			return
		}
		if !allowedReactions[req.Emoji] {
			writeError(w, http.StatusBadRequest, "emoji not allowed")
			return
		}
		ctx, cancel := reqCtx(r)
		defer cancel()

		exists, err := itemExists(ctx, k, id)
		if err != nil {
			serverError(w, "reaction: lookup", err)
			return
		}
		if !exists {
			writeError(w, http.StatusNotFound, "not found")
			return
		}
		if _, err := db.DB.ExecContext(ctx, `
			INSERT INTO `+k.table+` (`+k.col+`, user_id, emoji) VALUES (?, ?, ?)
			ON CONFLICT(`+k.col+`, user_id) DO UPDATE SET emoji = excluded.emoji`,
			id, me, req.Emoji); err != nil {
			serverError(w, "reaction: save", err)
			return
		}
		reactionAnswer(ctx, w, k, id, me)
	}
}

func removeReaction(k reactionKind) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		me := middleware.UserID(r)
		id, ok := pathInt(w, r, "id")
		if !ok {
			return
		}
		ctx, cancel := reqCtx(r)
		defer cancel()

		exists, err := itemExists(ctx, k, id)
		if err != nil {
			serverError(w, "reaction: lookup", err)
			return
		}
		if !exists {
			writeError(w, http.StatusNotFound, "not found")
			return
		}
		if _, err := db.DB.ExecContext(ctx,
			`DELETE FROM `+k.table+` WHERE `+k.col+` = ? AND user_id = ?`, id, me); err != nil {
			serverError(w, "reaction: remove", err)
			return
		}
		reactionAnswer(ctx, w, k, id, me)
	}
}

func AddPostReaction(w http.ResponseWriter, r *http.Request)    { addReaction(postReactions)(w, r) }
func RemovePostReaction(w http.ResponseWriter, r *http.Request) { removeReaction(postReactions)(w, r) }
func AddCommentReaction(w http.ResponseWriter, r *http.Request) { addReaction(commentReactions)(w, r) }
func RemoveCommentReaction(w http.ResponseWriter, r *http.Request) {
	removeReaction(commentReactions)(w, r)
}
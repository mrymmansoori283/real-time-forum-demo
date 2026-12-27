package handlers

import (
	"context"
	"database/sql"
	"net/http"
	"time"

	"real-time-forum/db"
	"real-time-forum/middleware"
	"real-time-forum/ws"
)

type Comment struct {
	ID        int        `json:"id"`
	PostID    int        `json:"post_id"`
	UserID    int        `json:"user_id"`
	Nickname  string     `json:"nickname"`
	Avatar    string     `json:"avatar"` 
	Content   string     `json:"content"`
	CreatedAt time.Time  `json:"created_at"`
	EditedAt  *time.Time `json:"edited_at"` 

	Reactions  map[string]int `json:"reactions"`   
	MyReaction string         `json:"my_reaction"` 
}

type createCommentRequest struct {
	Content string `json:"content"`
}

func CreateComment(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	postID, ok := pathInt(w, r, "id")
	if !ok {
		return
	}

	var req createCommentRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	content, msg := checkText("comment", req.Content, maxCommentChars)
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}

	ctx, cancel := reqCtx(r)
	defer cancel()

	exists, err := postExists(ctx, postID)
	if err != nil {
		serverError(w, "create comment: post lookup", err)
		return
	}
	if !exists {
		writeError(w, http.StatusNotFound, "post not found")
		return
	}

	nickname, err := db.UserNickname(me)
	if err != nil {
		serverError(w, "create comment: user lookup", err)
		return
	}
	avatar, err := db.GetAvatar(me)
	if err != nil {
		serverError(w, "create comment: avatar lookup", err)
		return
	}

	now := time.Now().UTC()
	res, err := db.DB.ExecContext(ctx,
		`INSERT INTO comments (post_id, user_id, content, created_at) VALUES (?, ?, ?, ?)`,
		postID, me, content, now)
	if err != nil {
		serverError(w, "create comment: insert", err)
		return
	}
	id, _ := res.LastInsertId()
	comment := Comment{
		ID: int(id), PostID: postID, UserID: me, Nickname: nickname, Avatar: avatar, Content: content, CreatedAt: now,
		Reactions: map[string]int{},
	}
	ws.Broadcast(ws.NewEvent("comment_new", comment)) 
	writeJSON(w, http.StatusCreated, comment)
}

func Comments(w http.ResponseWriter, r *http.Request) {
	postID, ok := pathInt(w, r, "id")
	if !ok {
		return
	}
	limit, offset := pagination(r)

	ctx, cancel := reqCtx(r)
	defer cancel()

	exists, err := postExists(ctx, postID)
	if err != nil {
		serverError(w, "comments: post lookup", err)
		return
	}
	if !exists {
		writeError(w, http.StatusNotFound, "post not found")
		return
	}
	comments, err := queryComments(ctx, postID, limit, offset, middleware.UserID(r))
	if err != nil {
		serverError(w, "comments", err)
		return
	}
	writeJSON(w, http.StatusOK, comments)
}

func postExists(ctx context.Context, id int) (bool, error) {
	var one int
	err := db.DB.QueryRowContext(ctx, `SELECT 1 FROM posts WHERE id = ?`, id).Scan(&one)
	if err == sql.ErrNoRows {
		return false, nil
	}
	return err == nil, err
}

func queryComments(ctx context.Context, postID, limit, offset, me int) ([]Comment, error) {
	rows, err := db.DB.QueryContext(ctx, `
		SELECT c.id, c.post_id, c.user_id, u.nickname, u.avatar, c.content, c.created_at, c.edited_at
		FROM comments c
		JOIN users u ON u.id = c.user_id
		WHERE c.post_id = ?
		ORDER BY c.id ASC
		LIMIT ? OFFSET ?`, postID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	comments := []Comment{}
	for rows.Next() {
		c := Comment{Reactions: map[string]int{}}
		var edited sql.NullTime
		if err := rows.Scan(&c.ID, &c.PostID, &c.UserID, &c.Nickname, &c.Avatar, &c.Content, &c.CreatedAt, &edited); err != nil {
			rows.Close()
			return nil, err
		}
		if edited.Valid {
			t := edited.Time
			c.EditedAt = &t
		}
		comments = append(comments, c)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	if len(comments) > 0 {
		ids := make([]int, len(comments))
		for i, c := range comments {
			ids[i] = c.ID
		}
		counts, mine, err := reactionData(ctx, commentReactions, ids, me)
		if err != nil {
			return nil, err
		}
		for i := range comments {
			if m, ok := counts[comments[i].ID]; ok {
				comments[i].Reactions = m
			}
			comments[i].MyReaction = mine[comments[i].ID]
		}
	}
	return comments, nil
}

func loadComment(ctx context.Context, id int) (*Comment, error) {
	c := Comment{Reactions: map[string]int{}}
	var edited sql.NullTime
	err := db.DB.QueryRowContext(ctx, `
		SELECT c.id, c.post_id, c.user_id, u.nickname, u.avatar, c.content, c.created_at, c.edited_at
		FROM comments c
		JOIN users u ON u.id = c.user_id
		WHERE c.id = ?`, id).Scan(&c.ID, &c.PostID, &c.UserID, &c.Nickname, &c.Avatar, &c.Content, &c.CreatedAt, &edited)
	if err != nil {
		return nil, err
	}
	if edited.Valid {
		t := edited.Time
		c.EditedAt = &t
	}
	return &c, nil
}

func UpdateComment(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, ok := pathInt(w, r, "id")
	if !ok {
		return
	}
	var req createCommentRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	content, msg := checkText("comment", req.Content, maxCommentChars)
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}

	ctx, cancel := reqCtx(r)
	defer cancel()

	c, err := loadComment(ctx, id)
	if err == sql.ErrNoRows {
		writeError(w, http.StatusNotFound, "comment not found")
		return
	}
	if err != nil {
		serverError(w, "update comment: lookup", err)
		return
	}
	if c.UserID != me {
		writeError(w, http.StatusForbidden, "you can only edit your own comments")
		return
	}

	now := time.Now().UTC()
	if _, err := db.DB.ExecContext(ctx, `UPDATE comments SET content = ?, edited_at = ? WHERE id = ?`, content, now, id); err != nil {
		serverError(w, "update comment", err)
		return
	}
	c.Content = content
	c.EditedAt = &now
	ws.Broadcast(ws.NewEvent("comment_updated", map[string]any{
		"id": id, "content": content, "edited_at": now,
	}))
	counts, mine, err := reactionData(ctx, commentReactions, []int{id}, me)
	if err != nil {
		serverError(w, "update comment: reactions", err)
		return
	}
	if m, ok := counts[id]; ok {
		c.Reactions = m
	}
	c.MyReaction = mine[id]
	writeJSON(w, http.StatusOK, c)
}

func DeleteComment(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, ok := pathInt(w, r, "id")
	if !ok {
		return
	}
	ctx, cancel := reqCtx(r)
	defer cancel()

	c, err := loadComment(ctx, id)
	if err == sql.ErrNoRows {
		writeError(w, http.StatusNotFound, "comment not found")
		return
	}
	if err != nil {
		serverError(w, "delete comment: lookup", err)
		return
	}
	if c.UserID != me {
		writeError(w, http.StatusForbidden, "you can only delete your own comments")
		return
	}
	if _, err := db.DB.ExecContext(ctx, `DELETE FROM comments WHERE id = ?`, id); err != nil {
		serverError(w, "delete comment", err)
		return
	}
	ws.Broadcast(ws.NewEvent("comment_deleted", map[string]any{"id": id, "post_id": c.PostID}))
	writeJSON(w, http.StatusOK, map[string]string{"message": "deleted"})
}
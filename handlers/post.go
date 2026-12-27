package handlers

import (
	"context"
	"database/sql"
	"net/http"
	"strconv"
	"strings"
	"time"

	"real-time-forum/db"
	"real-time-forum/media"
	"real-time-forum/middleware"
	"real-time-forum/ws"
)

type Category struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
}

type Post struct {
	ID           int        `json:"id"`
	Title        string     `json:"title"`
	Content      string     `json:"content"`
	UserID       int        `json:"user_id"`
	Nickname     string     `json:"nickname"`
	Avatar       string     `json:"avatar"`
	Categories   []Category `json:"categories"`
	Images       []string   `json:"images"`
	CommentCount int        `json:"comment_count"`
	CreatedAt    time.Time  `json:"created_at"`
	EditedAt     *time.Time `json:"edited_at"`

	Reactions  map[string]int `json:"reactions"`
	MyReaction string         `json:"my_reaction"`
}

func Categories(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := reqCtx(r)
	defer cancel()

	rows, err := db.DB.QueryContext(ctx, `SELECT id, name FROM categories ORDER BY name COLLATE NOCASE`)
	if err != nil {
		serverError(w, "categories", err)
		return
	}
	defer rows.Close()

	cats := []Category{}
	for rows.Next() {
		var c Category
		if err := rows.Scan(&c.ID, &c.Name); err != nil {
			serverError(w, "categories scan", err)
			return
		}
		cats = append(cats, c)
	}
	if err := rows.Err(); err != nil {
		serverError(w, "categories rows", err)
		return
	}
	writeJSON(w, http.StatusOK, cats)
}

type createPostRequest struct {
	Title      string   `json:"title"`
	Content    string   `json:"content"`
	Categories []int    `json:"categories"`
	Images     []string `json:"images"`
}

func CreatePost(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)

	var req createPostRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	title, msg := checkText("title", req.Title, maxTitleChars)
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	content, msg := checkText("content", req.Content, maxPostChars)
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}

	seen := map[int]bool{}
	cats := []int{}
	for _, id := range req.Categories {
		if id > 0 && !seen[id] {
			seen[id] = true
			cats = append(cats, id)
		}
	}
	if len(cats) == 0 {
		writeError(w, http.StatusBadRequest, "choose at least one category")
		return
	}
	if len(cats) > maxCategories {
		writeError(w, http.StatusBadRequest, "choose at most "+strconv.Itoa(maxCategories)+" categories")
		return
	}

	const maxPostImages = 4
	images := []string{}
	seenImg := map[string]bool{}
	for _, u := range req.Images {
		name := media.NameFromURL(u)
		if name == "" || !media.Exists(name) {
			writeError(w, http.StatusBadRequest, "invalid image")
			return
		}
		if !seenImg[name] {
			seenImg[name] = true
			images = append(images, name)
		}
	}
	if len(images) > maxPostImages {
		writeError(w, http.StatusBadRequest, "attach at most "+strconv.Itoa(maxPostImages)+" images")
		return
	}

	ctx, cancel := reqCtx(r)
	defer cancel()

	var found int
	err := db.DB.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM categories WHERE id IN (`+placeholders(len(cats))+`)`,
		intArgs(cats)...).Scan(&found)
	if err != nil {
		serverError(w, "create post: categories", err)
		return
	}
	if found != len(cats) {
		writeError(w, http.StatusBadRequest, "unknown category")
		return
	}

	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		serverError(w, "create post: begin", err)
		return
	}
	defer tx.Rollback()

	res, err := tx.ExecContext(ctx,
		`INSERT INTO posts (user_id, title, content, created_at) VALUES (?, ?, ?, ?)`,
		me, title, content, time.Now().UTC())
	if err != nil {
		serverError(w, "create post: insert", err)
		return
	}
	id64, _ := res.LastInsertId()
	postID := int(id64)

	for _, cid := range cats {
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO post_categories (post_id, category_id) VALUES (?, ?)`, postID, cid); err != nil {
			serverError(w, "create post: link category", err)
			return
		}
	}
	for _, name := range images {
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO post_images (post_id, file_path) VALUES (?, ?)`, postID, name); err != nil {
			serverError(w, "create post: link image", err)
			return
		}
	}
	if err := tx.Commit(); err != nil {
		serverError(w, "create post: commit", err)
		return
	}

	post, err := loadPost(ctx, me, postID)
	if err != nil {
		serverError(w, "create post: reload", err)
		return
	}
	ws.NotifyNewPost(me, postID, title)
	ws.Broadcast(ws.NewEvent("post_new", post))
	writeJSON(w, http.StatusCreated, post)
}

func Posts(w http.ResponseWriter, r *http.Request) {
	limit, offset := pagination(r)

	query := `
		SELECT p.id, p.title, p.content, p.user_id, u.nickname, u.avatar, p.created_at,
		       (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id), p.edited_at
		FROM posts p
		JOIN users u ON u.id = p.user_id`
	args := []any{}
	conds := []string{}

	if r.URL.Query().Get("mine") == "1" {
		conds = append(conds, `p.user_id = ?`)
		args = append(args, middleware.UserID(r))
	}
	if cat := strings.TrimSpace(r.URL.Query().Get("category")); cat != "" {
		catID, _ := strconv.Atoi(cat)
		conds = append(conds, `EXISTS (
			SELECT 1 FROM post_categories pc
			JOIN categories c ON c.id = pc.category_id
			WHERE pc.post_id = p.id AND (c.id = ? OR c.name = ? COLLATE NOCASE))`)
		args = append(args, catID, cat)
	}
	if len(conds) > 0 {
		query += ` WHERE ` + strings.Join(conds, ` AND `)
	}
	query += ` ORDER BY p.id DESC LIMIT ? OFFSET ?`
	args = append(args, limit, offset)

	ctx, cancel := reqCtx(r)
	defer cancel()

	posts, err := queryPosts(ctx, middleware.UserID(r), query, args...)
	if err != nil {
		serverError(w, "posts", err)
		return
	}
	writeJSON(w, http.StatusOK, posts)
}

func loadPost(ctx context.Context, me, id int) (*Post, error) {
	posts, err := queryPosts(ctx, me, `
		SELECT p.id, p.title, p.content, p.user_id, u.nickname, u.avatar, p.created_at,
		       (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id), p.edited_at
		FROM posts p
		JOIN users u ON u.id = p.user_id
		WHERE p.id = ?`, id)
	if err != nil {
		return nil, err
	}
	if len(posts) == 0 {
		return nil, sql.ErrNoRows
	}
	return &posts[0], nil
}

func queryPosts(ctx context.Context, me int, query string, args ...any) ([]Post, error) {
	rows, err := db.DB.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	posts := []Post{}
	for rows.Next() {
		p := Post{Categories: []Category{}, Images: []string{}, Reactions: map[string]int{}}
		var edited sql.NullTime
		if err := rows.Scan(&p.ID, &p.Title, &p.Content, &p.UserID, &p.Nickname, &p.Avatar, &p.CreatedAt, &p.CommentCount, &edited); err != nil {
			rows.Close()
			return nil, err
		}
		if edited.Valid {
			t := edited.Time
			p.EditedAt = &t
		}
		posts = append(posts, p)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	if len(posts) == 0 {
		return posts, nil
	}
	index := make(map[int]int, len(posts))
	ids := make([]int, len(posts))
	for i, p := range posts {
		index[p.ID] = i
		ids[i] = p.ID
	}
	crows, err := db.DB.QueryContext(ctx, `
		SELECT pc.post_id, c.id, c.name
		FROM post_categories pc
		JOIN categories c ON c.id = pc.category_id
		WHERE pc.post_id IN (`+placeholders(len(ids))+`)
		ORDER BY c.name COLLATE NOCASE`, intArgs(ids)...)
	if err != nil {
		return nil, err
	}
	defer crows.Close()
	for crows.Next() {
		var postID int
		var c Category
		if err := crows.Scan(&postID, &c.ID, &c.Name); err != nil {
			return nil, err
		}
		i := index[postID]
		posts[i].Categories = append(posts[i].Categories, c)
	}
	if err := crows.Err(); err != nil {
		return nil, err
	}
	crows.Close()

	irows, err := db.DB.QueryContext(ctx, `
		SELECT post_id, file_path
		FROM post_images
		WHERE post_id IN (`+placeholders(len(ids))+`)
		ORDER BY id`, intArgs(ids)...)
	if err != nil {
		return nil, err
	}
	defer irows.Close()
	for irows.Next() {
		var postID int
		var name string
		if err := irows.Scan(&postID, &name); err != nil {
			return nil, err
		}
		i := index[postID]
		posts[i].Images = append(posts[i].Images, media.URL(name))
	}
	if err := irows.Err(); err != nil {
		return nil, err
	}
	irows.Close()

	counts, mine, err := reactionData(ctx, postReactions, ids, me)
	if err != nil {
		return nil, err
	}
	for i := range posts {
		if m, ok := counts[posts[i].ID]; ok {
			posts[i].Reactions = m
		}
		posts[i].MyReaction = mine[posts[i].ID]
	}
	return posts, nil
}

type updatePostRequest struct {
	Title   string `json:"title"`
	Content string `json:"content"`
}

func UpdatePost(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, ok := pathInt(w, r, "id")
	if !ok {
		return
	}
	var req updatePostRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	title, msg := checkText("title", req.Title, maxTitleChars)
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	content, msg := checkText("content", req.Content, maxPostChars)
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}

	ctx, cancel := reqCtx(r)
	defer cancel()

	owner, found, err := postOwner(ctx, id)
	if err != nil {
		serverError(w, "update post: lookup", err)
		return
	}
	if !found {
		writeError(w, http.StatusNotFound, "post not found")
		return
	}
	if owner != me {
		writeError(w, http.StatusForbidden, "you can only edit your own posts")
		return
	}
	if _, err := db.DB.ExecContext(ctx,
		`UPDATE posts SET title = ?, content = ?, edited_at = ? WHERE id = ?`,
		title, content, time.Now().UTC(), id); err != nil {
		serverError(w, "update post", err)
		return
	}
	post, err := loadPost(ctx, me, id)
	if err != nil {
		serverError(w, "update post: reload", err)
		return
	}
	ws.Broadcast(ws.NewEvent("post_updated", map[string]any{
		"id": id, "title": post.Title, "content": post.Content, "edited_at": post.EditedAt,
	}))
	writeJSON(w, http.StatusOK, post)
}

func DeletePost(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, ok := pathInt(w, r, "id")
	if !ok {
		return
	}
	ctx, cancel := reqCtx(r)
	defer cancel()

	owner, found, err := postOwner(ctx, id)
	if err != nil {
		serverError(w, "delete post: lookup", err)
		return
	}
	if !found {
		writeError(w, http.StatusNotFound, "post not found")
		return
	}
	if owner != me {
		writeError(w, http.StatusForbidden, "you can only delete your own posts")
		return
	}

	names := []string{}
	rows, err := db.DB.QueryContext(ctx, `SELECT file_path FROM post_images WHERE post_id = ?`, id)
	if err != nil {
		serverError(w, "delete post: images", err)
		return
	}
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			rows.Close()
			serverError(w, "delete post: images scan", err)
			return
		}
		names = append(names, name)
	}
	rows.Close()

	if _, err := db.DB.ExecContext(ctx, `DELETE FROM posts WHERE id = ?`, id); err != nil {
		serverError(w, "delete post", err)
		return
	}
	media.Remove(names...)
	ws.Broadcast(ws.NewEvent("post_deleted", map[string]any{"id": id}))
	writeJSON(w, http.StatusOK, map[string]string{"message": "deleted"})
}

func postOwner(ctx context.Context, id int) (owner int, found bool, err error) {
	err = db.DB.QueryRowContext(ctx, `SELECT user_id FROM posts WHERE id = ?`, id).Scan(&owner)
	if err == sql.ErrNoRows {
		return 0, false, nil
	}
	return owner, err == nil, err
}

func placeholders(n int) string {
	return strings.TrimSuffix(strings.Repeat("?,", n), ",")
}

func intArgs(ids []int) []any {
	args := make([]any, len(ids))
	for i, id := range ids {
		args[i] = id
	}
	return args
}
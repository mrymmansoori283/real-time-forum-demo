package handlers

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"

	"real-time-forum/db"
	"real-time-forum/middleware"
	"real-time-forum/ws"
)

type Group struct {
	ID          int       `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	CreatedAt   time.Time `json:"created_at"`
	AdminID     int       `json:"admin_id"`
	Admin       string    `json:"admin"`
	MemberCount int       `json:"member_count"`
	IsMember    bool      `json:"is_member"`
	Role        string    `json:"role"`

	HasRequested bool `json:"has_requested"`
}

type GroupMember struct {
	UserID   int       `json:"user_id"`
	Nickname string    `json:"nickname"`
	Avatar   string    `json:"avatar"`
	Role     string    `json:"role"`
	JoinedAt time.Time `json:"joined_at"`
}

type GroupDetail struct {
	Group
	Members []GroupMember `json:"members,omitempty"`
}

type groupRequest struct {
	Name        string `json:"name"`
	Description string `json:"description"`
}

// ---------- membership check, used by EVERY group route ----------

func groupAccess(w http.ResponseWriter, r *http.Request, me int) (groupID int, role string, ok bool) {
	groupID, ok = pathInt(w, r, "id")
	if !ok {
		return 0, "", false
	}
	exists, role, err := db.GroupMembership(groupID, me)
	switch {
	case err != nil:
		serverError(w, "group access", err)
	case !exists:
		writeError(w, http.StatusNotFound, "group not found")
	case role == "":
		writeError(w, http.StatusForbidden, "you are not a member of this group")
	default:
		return groupID, role, true
	}
	return 0, "", false
}

func groupAdminAccess(w http.ResponseWriter, r *http.Request, me int) (int, bool) {
	groupID, role, ok := groupAccess(w, r, me)
	if !ok {
		return 0, false
	}
	if role != "admin" {
		writeError(w, http.StatusForbidden, "only the group admin can do this")
		return 0, false
	}
	return groupID, true
}

func CreateGroup(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)

	var req groupRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	name, desc, msg := validateGroup(req)
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}

	ctx, cancel := reqCtx(r)
	defer cancel()

	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		serverError(w, "create group: begin", err)
		return
	}
	defer tx.Rollback()

	now := time.Now().UTC()
	res, err := tx.ExecContext(ctx,
		`INSERT INTO "groups" (name, description, admin_id, created_at) VALUES (?, ?, ?, ?)`,
		name, desc, me, now)
	if isUnique(err) {
		writeError(w, http.StatusConflict, "a group with this name already exists")
		return
	}
	if err != nil {
		serverError(w, "create group: insert", err)
		return
	}
	id64, _ := res.LastInsertId()
	groupID := int(id64)

	if _, err := tx.ExecContext(ctx,
		`INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'admin', ?)`,
		groupID, me, now); err != nil {
		serverError(w, "create group: admin", err)
		return
	}
	if err := tx.Commit(); err != nil {
		serverError(w, "create group: commit", err)
		return
	}

	g, err := loadGroup(ctx, groupID, me)
	if err != nil {
		serverError(w, "create group: reload", err)
		return
	}
	writeJSON(w, http.StatusCreated, g)
}

func Groups(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	limit, offset := pagination(r)

	query := groupSelect
	args := []any{me, me}
	if q := strings.TrimSpace(r.URL.Query().Get("q")); q != "" {
		like := "%" + escapeLike(q) + "%"
		query += ` WHERE g.name LIKE ? ESCAPE '\' OR g.description LIKE ? ESCAPE '\'`
		args = append(args, like, like)
	}
	query += ` ORDER BY g.name COLLATE NOCASE LIMIT ? OFFSET ?`
	args = append(args, limit, offset)

	ctx, cancel := reqCtx(r)
	defer cancel()

	rows, err := db.DB.QueryContext(ctx, query, args...)
	if err != nil {
		serverError(w, "groups", err)
		return
	}
	defer rows.Close()

	groups := []Group{}
	for rows.Next() {
		g, err := scanGroup(rows)
		if err != nil {
			serverError(w, "groups scan", err)
			return
		}
		groups = append(groups, g)
	}
	if err := rows.Err(); err != nil {
		serverError(w, "groups rows", err)
		return
	}
	writeJSON(w, http.StatusOK, groups)
}

// GET /api/groups/{id}   (member list only for members)
func GetGroup(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, ok := pathInt(w, r, "id")
	if !ok {
		return
	}
	ctx, cancel := reqCtx(r)
	defer cancel()

	g, err := loadGroup(ctx, id, me)
	if err == sql.ErrNoRows {
		writeError(w, http.StatusNotFound, "group not found")
		return
	}
	if err != nil {
		serverError(w, "get group", err)
		return
	}

	detail := GroupDetail{Group: *g}
	if g.IsMember {
		members, err := queryMembers(ctx, id)
		if err != nil {
			serverError(w, "get group: members", err)
			return
		}
		detail.Members = members
	}
	writeJSON(w, http.StatusOK, detail)
}

func JoinGroup(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, ok := pathInt(w, r, "id")
	if !ok {
		return
	}
	exists, role, err := db.GroupMembership(id, me)
	if err != nil {
		serverError(w, "join group", err)
		return
	}
	if !exists {
		writeError(w, http.StatusNotFound, "group not found")
		return
	}
	if role != "" {
		writeError(w, http.StatusConflict, "you are already a member of this group")
		return
	}

	err = db.AddJoinRequest(id, me)
	if errors.Is(err, db.ErrAlreadyRequested) {
		writeError(w, http.StatusConflict, "you already sent a request to this group")
		return
	}
	if err != nil {
		serverError(w, "join group: request", err)
		return
	}
	ws.NotifyJoinRequest(id, me)

	ctx, cancel := reqCtx(r)
	defer cancel()

	g, err := loadGroup(ctx, id, me)
	if err != nil {
		serverError(w, "join group: reload", err)
		return
	}
	writeJSON(w, http.StatusOK, g)
}

func CancelJoinRequest(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, ok := pathInt(w, r, "id")
	if !ok {
		return
	}
	removed, err := db.DeleteJoinRequest(id, me)
	if err != nil {
		serverError(w, "cancel request", err)
		return
	}
	if !removed {
		writeError(w, http.StatusNotFound, "you have no pending request for this group")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "cancelled"})
}

func GroupRequests(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, ok := groupAdminAccess(w, r, me)
	if !ok {
		return
	}
	list, err := db.JoinRequests(id)
	if err != nil {
		serverError(w, "group requests", err)
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func ApproveJoinRequest(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, ok := groupAdminAccess(w, r, me)
	if !ok {
		return
	}
	target, ok := pathInt(w, r, "userId")
	if !ok {
		return
	}
	pending, err := db.HasJoinRequest(id, target)
	if err != nil {
		serverError(w, "approve request", err)
		return
	}
	if !pending {
		writeError(w, http.StatusNotFound, "no pending request from this user")
		return
	}
	switch err := db.AddGroupMember(id, target); {
	case errors.Is(err, db.ErrAlreadyMember):
		writeError(w, http.StatusConflict, "that user is already in the group")
		return
	case err != nil:
		serverError(w, "approve request: add", err)
		return
	}
	ws.NotifyGroupMemberJoined(id, target)
	ws.NotifyAddedToGroup(id, me, target)
	writeJSON(w, http.StatusOK, map[string]string{"status": "approved"})
}

func RejectJoinRequest(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, ok := groupAdminAccess(w, r, me)
	if !ok {
		return
	}
	target, ok := pathInt(w, r, "userId")
	if !ok {
		return
	}
	removed, err := db.DeleteJoinRequest(id, target)
	if err != nil {
		serverError(w, "reject request", err)
		return
	}
	if !removed {
		writeError(w, http.StatusNotFound, "no pending request from this user")
		return
	}
	ws.NotifyJoinRejected(id, me, target)
	writeJSON(w, http.StatusOK, map[string]string{"status": "rejected"})
}

func LeaveGroup(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, role, ok := groupAccess(w, r, me)
	if !ok {
		return
	}
	if role == "admin" {
		writeError(w, http.StatusConflict, "the admin cannot leave the group; delete it instead")
		return
	}
	ctx, cancel := reqCtx(r)
	defer cancel()

	if _, err := db.DB.ExecContext(ctx,
		`DELETE FROM group_members WHERE group_id = ? AND user_id = ?`, id, me); err != nil {
		serverError(w, "leave group", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "left"})
}

func UpdateGroup(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, ok := groupAdminAccess(w, r, me)
	if !ok {
		return
	}
	var req groupRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	name, desc, msg := validateGroup(req)
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	ctx, cancel := reqCtx(r)
	defer cancel()

	_, err := db.DB.ExecContext(ctx,
		`UPDATE "groups" SET name = ?, description = ? WHERE id = ?`, name, desc, id)
	if isUnique(err) {
		writeError(w, http.StatusConflict, "a group with this name already exists")
		return
	}
	if err != nil {
		serverError(w, "update group", err)
		return
	}
	g, err := loadGroup(ctx, id, me)
	if err != nil {
		serverError(w, "update group: reload", err)
		return
	}
	writeJSON(w, http.StatusOK, g)
}

func DeleteGroup(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, ok := groupAdminAccess(w, r, me)
	if !ok {
		return
	}
	ctx, cancel := reqCtx(r)
	defer cancel()

	if _, err := db.DB.ExecContext(ctx, `DELETE FROM "groups" WHERE id = ?`, id); err != nil {
		serverError(w, "delete group", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

func RemoveGroupMember(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, ok := groupAdminAccess(w, r, me)
	if !ok {
		return
	}
	target, ok := pathInt(w, r, "userId")
	if !ok {
		return
	}
	if target == me {
		writeError(w, http.StatusBadRequest, "you are the admin; delete the group instead")
		return
	}
	ctx, cancel := reqCtx(r)
	defer cancel()

	res, err := db.DB.ExecContext(ctx,
		`DELETE FROM group_members WHERE group_id = ? AND user_id = ?`, id, target)
	if err != nil {
		serverError(w, "remove member", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "that user is not a member of this group")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "removed"})
}

const groupSelect = `
	SELECT g.id, g.name, g.description, g.created_at, a.id, a.nickname,
	       (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id),
	       COALESCE((SELECT m.role FROM group_members m WHERE m.group_id = g.id AND m.user_id = ?), ''),
	       EXISTS (SELECT 1 FROM group_join_requests r WHERE r.group_id = g.id AND r.user_id = ?)
	FROM "groups" g
	JOIN users a ON a.id = g.admin_id`

type rowScanner interface{ Scan(dest ...any) error }

func scanGroup(s rowScanner) (Group, error) {
	var g Group
	err := s.Scan(&g.ID, &g.Name, &g.Description, &g.CreatedAt, &g.AdminID, &g.Admin, &g.MemberCount, &g.Role, &g.HasRequested)
	g.IsMember = g.Role != ""
	return g, err
}

func loadGroup(ctx context.Context, id, me int) (*Group, error) {
	g, err := scanGroup(db.DB.QueryRowContext(ctx, groupSelect+` WHERE g.id = ?`, me, me, id))
	if err != nil {
		return nil, err
	}
	return &g, nil
}

func queryMembers(ctx context.Context, groupID int) ([]GroupMember, error) {
	rows, err := db.DB.QueryContext(ctx, `
		SELECT u.id, u.nickname, u.avatar, m.role, m.joined_at
		FROM group_members m
		JOIN users u ON u.id = m.user_id
		WHERE m.group_id = ?
		ORDER BY m.role = 'admin' DESC, u.nickname COLLATE NOCASE`, groupID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	members := []GroupMember{}
	for rows.Next() {
		var m GroupMember
		if err := rows.Scan(&m.UserID, &m.Nickname, &m.Avatar, &m.Role, &m.JoinedAt); err != nil {
			return nil, err
		}
		members = append(members, m)
	}
	return members, rows.Err()
}

func validateGroup(req groupRequest) (name, desc, msg string) {
	name, msg = checkText("name", req.Name, maxGroupNameChars)
	if msg != "" {
		return "", "", msg
	}
	if strings.TrimSpace(req.Description) == "" {
		return name, "", ""
	}
	desc, msg = checkText("description", req.Description, maxGroupDescChars)
	return name, desc, msg
}

func escapeLike(s string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s)
}
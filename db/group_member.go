package db

import (
	"database/sql"
	"errors"
	"strings"
	"time"
)

var ErrAlreadyMember = errors.New("user is already a member of the group")

var ErrAlreadyRequested = errors.New("a join request already exists")

type GroupCandidate struct {
	ID        int    `json:"id"`
	Nickname  string `json:"nickname"`
	Avatar    string `json:"avatar"`    
	Online    bool   `json:"online"`    
	Requested bool   `json:"requested"` 
}

type JoinRequest struct {
	UserID    int       `json:"user_id"`
	Nickname  string    `json:"nickname"`
	Avatar    string    `json:"avatar"` 
	CreatedAt time.Time `json:"created_at"`
}

func GroupCandidates(groupID int) ([]GroupCandidate, error) {
	c, cancel := ctx()
	defer cancel()

	rows, err := DB.QueryContext(c, `
		SELECT u.id, u.nickname, u.avatar,
		       EXISTS (SELECT 1 FROM group_join_requests r
		               WHERE r.group_id = ? AND r.user_id = u.id)
		FROM users u
		WHERE u.id NOT IN (SELECT user_id FROM group_members WHERE group_id = ?)
		ORDER BY u.nickname COLLATE NOCASE`, groupID, groupID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	users := []GroupCandidate{}
	for rows.Next() {
		var u GroupCandidate
		if err := rows.Scan(&u.ID, &u.Nickname, &u.Avatar, &u.Requested); err != nil {
			return nil, err
		}
		users = append(users, u)
	}
	return users, rows.Err()
}


func AddGroupMember(groupID, userID int) error {
	c, cancel := ctx()
	defer cancel()

	tx, err := DB.BeginTx(c, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback() 

	_, err = tx.ExecContext(c,
		`INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)`,
		groupID, userID, time.Now().UTC())
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE constraint failed") {
			return ErrAlreadyMember
		}
		return err
	}

	if _, err = tx.ExecContext(c,
		`DELETE FROM group_join_requests WHERE group_id = ? AND user_id = ?`,
		groupID, userID); err != nil {
		return err
	}
	return tx.Commit()
}

func GroupAdminID(groupID int) (int, error) {
	c, cancel := ctx()
	defer cancel()

	var id int
	err := DB.QueryRowContext(c, `SELECT admin_id FROM "groups" WHERE id = ?`, groupID).Scan(&id)
	return id, err
}

func AddJoinRequest(groupID, userID int) error {
	c, cancel := ctx()
	defer cancel()

	_, err := DB.ExecContext(c,
		`INSERT INTO group_join_requests (group_id, user_id, created_at) VALUES (?, ?, ?)`,
		groupID, userID, time.Now().UTC())
	if err != nil && strings.Contains(err.Error(), "UNIQUE constraint failed") {
		return ErrAlreadyRequested
	}
	return err
}

func DeleteJoinRequest(groupID, userID int) (bool, error) {
	c, cancel := ctx()
	defer cancel()

	res, err := DB.ExecContext(c,
		`DELETE FROM group_join_requests WHERE group_id = ? AND user_id = ?`, groupID, userID)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

func HasJoinRequest(groupID, userID int) (bool, error) {
	c, cancel := ctx()
	defer cancel()

	var one int
	err := DB.QueryRowContext(c,
		`SELECT 1 FROM group_join_requests WHERE group_id = ? AND user_id = ?`, groupID, userID).Scan(&one)
	if err == sql.ErrNoRows {
		return false, nil
	}
	return err == nil, err
}

func JoinRequests(groupID int) ([]JoinRequest, error) {
	c, cancel := ctx()
	defer cancel()

	rows, err := DB.QueryContext(c, `
		SELECT r.user_id, u.nickname, u.avatar, r.created_at
		FROM group_join_requests r
		JOIN users u ON u.id = r.user_id
		WHERE r.group_id = ?
		ORDER BY r.created_at`, groupID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := []JoinRequest{}
	for rows.Next() {
		var jr JoinRequest
		if err := rows.Scan(&jr.UserID, &jr.Nickname, &jr.Avatar, &jr.CreatedAt); err != nil {
			return nil, err
		}
		list = append(list, jr)
	}
	return list, rows.Err()
}
package db

import (
	"database/sql"
	"time"
)

type GroupMessage struct {
	ID        int       `json:"id"`
	GroupID   int       `json:"group_id"`
	SenderID  int       `json:"sender_id"`
	Sender    string    `json:"sender"`
	Avatar    string    `json:"avatar"`
	Content   string    `json:"content"`
	CreatedAt time.Time `json:"created_at"`
}

func GroupMembership(groupID, userID int) (exists bool, role string, err error) {
	c, cancel := ctx()
	defer cancel()
	var r sql.NullString
	err = DB.QueryRowContext(c, `
		SELECT gm.role
		FROM "groups" g
		LEFT JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = ?
		WHERE g.id = ?`, userID, groupID).Scan(&r)
	if err == sql.ErrNoRows {
		return false, "", nil
	}
	if err != nil {
		return false, "", err
	}
	return true, r.String, nil
}

func IsGroupMember(groupID, userID int) (bool, error) {
	_, role, err := GroupMembership(groupID, userID)
	return role != "", err
}

func GroupMemberIDs(groupID int) ([]int, error) {
	c, cancel := ctx()
	defer cancel()
	rows, err := DB.QueryContext(c, `SELECT user_id FROM group_members WHERE group_id = ?`, groupID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := []int{}
	for rows.Next() {
		var id int
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func GroupName(groupID int) (string, error) {
	c, cancel := ctx()
	defer cancel()
	var name string
	err := DB.QueryRowContext(c, `SELECT name FROM "groups" WHERE id = ?`, groupID).Scan(&name)
	return name, err
}

func InsertGroupMessage(groupID, senderID int, content string) (int64, time.Time, error) {
	c, cancel := ctx()
	defer cancel()
	now := time.Now().UTC()
	res, err := DB.ExecContext(c,
		`INSERT INTO group_messages (group_id, sender_id, content, created_at)
		 VALUES (?, ?, ?, ?)`, groupID, senderID, content, now)
	if err != nil {
		return 0, time.Time{}, err
	}
	id, err := res.LastInsertId()
	return id, now, err
}

func GetGroupMessages(groupID, limit, offset int) ([]GroupMessage, error) {
	c, cancel := ctx()
	defer cancel()
	rows, err := DB.QueryContext(c, `
		SELECT m.id, m.group_id, m.sender_id, u.nickname, u.avatar, m.content, m.created_at
		FROM group_messages m
		JOIN users u ON u.id = m.sender_id
		WHERE m.group_id = ?
		ORDER BY m.id DESC
		LIMIT ? OFFSET ?`, groupID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	msgs := []GroupMessage{}
	for rows.Next() {
		var m GroupMessage
		if err := rows.Scan(&m.ID, &m.GroupID, &m.SenderID, &m.Sender, &m.Avatar, &m.Content, &m.CreatedAt); err != nil {
			return nil, err
		}
		msgs = append(msgs, m)
	}
	return msgs, rows.Err()
}
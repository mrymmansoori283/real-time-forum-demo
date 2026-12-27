package db

import (
	"context"
	"database/sql"
	"time"
)

type Message struct {
	ID         int       `json:"id"`
	SenderID   int       `json:"sender_id"`
	Sender     string    `json:"sender"`
	ReceiverID int       `json:"receiver_id"`
	Content    string    `json:"content"`
	CreatedAt  time.Time `json:"created_at"`

	Images     []string       `json:"images"`
	Deleted    bool           `json:"deleted"`
	Reactions  map[string]int `json:"reactions"`
	MyReaction string         `json:"my_reaction"`
}

type ChatUser struct {
	ID            int        `json:"id"`
	Nickname      string     `json:"nickname"`
	Avatar        string     `json:"avatar"`
	Online        bool       `json:"online"`
	LastMessageID int        `json:"last_message_id"`
	LastMessage   string     `json:"last_message"`
	LastMessageAt *time.Time `json:"last_message_at"`
	Unread        int        `json:"unread"`
}

const queryTimeout = 5 * time.Second

func ctx() (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.Background(), queryTimeout)
}

func UserNickname(id int) (string, error) {
	c, cancel := ctx()
	defer cancel()
	var nick string
	err := DB.QueryRowContext(c, `SELECT nickname FROM users WHERE id = ?`, id).Scan(&nick)
	return nick, err
}

func UserExists(id int) (bool, error) {
	_, err := UserNickname(id)
	if err == sql.ErrNoRows {
		return false, nil
	}
	return err == nil, err
}

func GetMessages(me, other, limit, offset int) ([]Message, error) {
	c, cancel := ctx()
	defer cancel()
	rows, err := DB.QueryContext(c, `
		SELECT m.id, m.sender_id, u.nickname, m.receiver_id, m.content, m.created_at,
		       m.deleted_at IS NOT NULL
		FROM messages m
		JOIN users u ON u.id = m.sender_id
		WHERE ((m.sender_id = ?1 AND m.receiver_id = ?2)
		    OR (m.sender_id = ?2 AND m.receiver_id = ?1))
		  AND NOT EXISTS (SELECT 1 FROM message_deletions d
		                  WHERE d.message_id = m.id AND d.user_id = ?1) -- "delete for me"
		ORDER BY m.id DESC
		LIMIT ?3 OFFSET ?4`, me, other, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	msgs := []Message{}
	for rows.Next() {
		m := Message{Images: []string{}, Reactions: map[string]int{}}
		if err := rows.Scan(&m.ID, &m.SenderID, &m.Sender, &m.ReceiverID, &m.Content, &m.CreatedAt, &m.Deleted); err != nil {
			return nil, err
		}
		msgs = append(msgs, m)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	if err := enrichMessages(c, me, msgs); err != nil {
		return nil, err
	}
	return msgs, nil
}

func ListChatUsers(me int) ([]ChatUser, error) {
	c, cancel := ctx()
	defer cancel()
	rows, err := DB.QueryContext(c, `
		WITH conv AS (
			SELECT CASE WHEN sender_id = ?1 THEN receiver_id ELSE sender_id END AS other,
			       MAX(id) AS last_id
			FROM messages
			WHERE (sender_id = ?1 OR receiver_id = ?1)
			  AND NOT EXISTS (SELECT 1 FROM message_deletions d
			                  WHERE d.message_id = messages.id AND d.user_id = ?1)
			GROUP BY other
		)
		SELECT u.id, u.nickname, u.avatar, conv.last_id,
		       CASE WHEN m.deleted_at IS NOT NULL THEN 'Message deleted'
		            WHEN m.content = '' THEN '📷 Photo'
		            ELSE m.content END,
		       m.created_at,
		       (SELECT COUNT(*) FROM messages x
		        WHERE x.sender_id = u.id AND x.receiver_id = ?1 AND x.is_read = 0 AND x.deleted_at IS NULL
		          AND NOT EXISTS (SELECT 1 FROM message_deletions d
		                          WHERE d.message_id = x.id AND d.user_id = ?1))
		FROM users u
		LEFT JOIN conv ON conv.other = u.id
		LEFT JOIN messages m ON m.id = conv.last_id
		WHERE u.id != ?1
		ORDER BY conv.last_id IS NULL, conv.last_id DESC, u.nickname COLLATE NOCASE`, me)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	users := []ChatUser{}
	for rows.Next() {
		var u ChatUser
		var lastID sql.NullInt64
		var content sql.NullString
		var at sql.NullTime
		if err := rows.Scan(&u.ID, &u.Nickname, &u.Avatar, &lastID, &content, &at, &u.Unread); err != nil {
			return nil, err
		}
		if lastID.Valid {
			u.LastMessageID = int(lastID.Int64)
			u.LastMessage = content.String
			t := at.Time
			u.LastMessageAt = &t
		}
		users = append(users, u)
	}
	return users, rows.Err()
}
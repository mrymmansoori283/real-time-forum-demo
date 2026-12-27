package db

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"real-time-forum/media"
)


var ErrAlreadyDeleted = errors.New("message already deleted")


func InsertMessageWithImages(senderID, receiverID int, content string, images []string) (int64, time.Time, error) {
	c, cancel := ctx()
	defer cancel()

	tx, err := DB.BeginTx(c, nil)
	if err != nil {
		return 0, time.Time{}, err
	}
	defer tx.Rollback() 

	now := time.Now().UTC()
	res, err := tx.ExecContext(c,
		`INSERT INTO messages (sender_id, receiver_id, content, created_at, is_read)
		 VALUES (?, ?, ?, ?, 0)`, senderID, receiverID, content, now)
	if err != nil {
		return 0, time.Time{}, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return 0, time.Time{}, err
	}
	for _, name := range images {
		if _, err := tx.ExecContext(c,
			`INSERT INTO message_attachments (message_id, file_path) VALUES (?, ?)`, id, name); err != nil {
			return 0, time.Time{}, err
		}
	}
	return id, now, tx.Commit()
}

func MarkMessagesRead(me, peer int) error {
	c, cancel := ctx()
	defer cancel()
	_, err := DB.ExecContext(c,
		`UPDATE messages SET is_read = 1 WHERE sender_id = ? AND receiver_id = ? AND is_read = 0`, peer, me)
	return err
}

// ---------- who is in a message ----------

type MessageParties struct {
	SenderID   int
	ReceiverID int
	Deleted    bool 
}

func GetMessageParties(id int) (MessageParties, error) {
	c, cancel := ctx()
	defer cancel()
	var p MessageParties
	var deletedAt sql.NullTime
	err := DB.QueryRowContext(c,
		`SELECT sender_id, receiver_id, deleted_at FROM messages WHERE id = ?`, id).
		Scan(&p.SenderID, &p.ReceiverID, &deletedAt)
	p.Deleted = deletedAt.Valid
	return p, err
}

// ---------- delete ----------

func HideMessageForUser(msgID, userID int) error {
	c, cancel := ctx()
	defer cancel()
	_, err := DB.ExecContext(c,
		`INSERT OR IGNORE INTO message_deletions (message_id, user_id) VALUES (?, ?)`, msgID, userID)
	return err
}

func IsHiddenForUser(msgID, userID int) (bool, error) {
	c, cancel := ctx()
	defer cancel()
	var one int
	err := DB.QueryRowContext(c,
		`SELECT 1 FROM message_deletions WHERE message_id = ? AND user_id = ?`, msgID, userID).Scan(&one)
	if err == sql.ErrNoRows {
		return false, nil
	}
	return err == nil, err
}


func DeleteMessageForAll(msgID, senderID int) ([]string, error) {
	c, cancel := ctx()
	defer cancel()

	tx, err := DB.BeginTx(c, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	res, err := tx.ExecContext(c,
		`UPDATE messages SET deleted_at = ?, content = ''
		 WHERE id = ? AND sender_id = ? AND deleted_at IS NULL`,
		time.Now().UTC(), msgID, senderID)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, ErrAlreadyDeleted
	}

	rows, err := tx.QueryContext(c, `SELECT file_path FROM message_attachments WHERE message_id = ?`, msgID)
	if err != nil {
		return nil, err
	}
	var files []string
	for rows.Next() {
		var f string
		if err := rows.Scan(&f); err != nil {
			rows.Close()
			return nil, err
		}
		files = append(files, f)
	}
	rows.Close()

	if _, err := tx.ExecContext(c, `DELETE FROM message_attachments WHERE message_id = ?`, msgID); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(c, `DELETE FROM message_reactions WHERE message_id = ?`, msgID); err != nil {
		return nil, err
	}
	return files, tx.Commit()
}

// ---------- reactions ----------

func SetReaction(msgID, userID int, emoji string) error {
	c, cancel := ctx()
	defer cancel()
	_, err := DB.ExecContext(c,
		`INSERT INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)
		 ON CONFLICT(message_id, user_id) DO UPDATE
		 SET emoji = excluded.emoji, created_at = CURRENT_TIMESTAMP`, msgID, userID, emoji)
	return err
}

func RemoveReaction(msgID, userID int) error {
	c, cancel := ctx()
	defer cancel()
	_, err := DB.ExecContext(c,
		`DELETE FROM message_reactions WHERE message_id = ? AND user_id = ?`, msgID, userID)
	return err
}

func ReactionCounts(msgID int) (map[string]int, error) {
	c, cancel := ctx()
	defer cancel()
	rows, err := DB.QueryContext(c,
		`SELECT emoji, COUNT(*) FROM message_reactions WHERE message_id = ? GROUP BY emoji`, msgID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	counts := map[string]int{}
	for rows.Next() {
		var emoji string
		var n int
		if err := rows.Scan(&emoji, &n); err != nil {
			return nil, err
		}
		counts[emoji] = n
	}
	return counts, rows.Err()
}

// ---------- filling a page of history ----------

func enrichMessages(c context.Context, me int, msgs []Message) error {
	if len(msgs) == 0 {
		return nil
	}
	byID := make(map[int]*Message, len(msgs))
	args := make([]any, len(msgs))
	for i := range msgs {
		byID[msgs[i].ID] = &msgs[i]
		args[i] = msgs[i].ID
	}
	marks := strings.TrimSuffix(strings.Repeat("?,", len(args)), ",")

	rows, err := DB.QueryContext(c,
		`SELECT message_id, file_path FROM message_attachments
		 WHERE message_id IN (`+marks+`) ORDER BY id`, args...)
	if err != nil {
		return err
	}
	for rows.Next() {
		var id int
		var name string
		if err := rows.Scan(&id, &name); err != nil {
			rows.Close()
			return err
		}
		if m := byID[id]; m != nil {
			m.Images = append(m.Images, media.URL(name))
		}
	}
	rows.Close()

	rows, err = DB.QueryContext(c,
		`SELECT message_id, user_id, emoji FROM message_reactions
		 WHERE message_id IN (`+marks+`)`, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id, uid int
		var emoji string
		if err := rows.Scan(&id, &uid, &emoji); err != nil {
			return err
		}
		if m := byID[id]; m != nil {
			m.Reactions[emoji]++
			if uid == me {
				m.MyReaction = emoji
			}
		}
	}
	return rows.Err()
}
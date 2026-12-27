package db

import (
	"database/sql"
	"time"

	"real-time-forum/media"
)


const StoryLifetime = 24 * time.Hour

type Story struct {
	ID        int       `json:"id"`
	UserID    int       `json:"user_id"`
	Nickname  string    `json:"nickname"`
	Avatar string `json:"avatar"` 
	Image     string    `json:"image"` 
	Caption   string    `json:"caption"`
	CreatedAt time.Time `json:"created_at"`
	ExpiresAt time.Time `json:"expires_at"`
	Viewed    bool      `json:"viewed"` 
	Views     int       `json:"views"`  
}

type StoryGroup struct {
	UserID    int     `json:"user_id"`
	Nickname  string  `json:"nickname"`
	Avatar string `json:"avatar"` 
	AllViewed bool    `json:"all_viewed"` 
	Stories   []Story `json:"stories"`
}

type StoryView struct {
	UserID   int       `json:"user_id"`
	Nickname string    `json:"nickname"`
	ViewedAt time.Time `json:"viewed_at"`
}

func CreateStory(userID int, imageName, caption string) (Story, error) {
	c, cancel := ctx()
	defer cancel()
	now := time.Now().UTC()
	exp := now.Add(StoryLifetime)
	res, err := DB.ExecContext(c,
		`INSERT INTO stories (user_id, image_path, caption, created_at, expires_at)
		 VALUES (?, ?, ?, ?, ?)`, userID, imageName, caption, now, exp)
	if err != nil {
		return Story{}, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return Story{}, err
	}
	nick, err := UserNickname(userID)
	if err != nil {
		return Story{}, err
	}
	avatar, err := GetAvatar(userID)
	if err != nil {
		return Story{}, err
	}
	return Story{ID: int(id), UserID: userID, Nickname: nick, Avatar: avatar, Image: media.URL(imageName),		Caption: caption, CreatedAt: now, ExpiresAt: exp}, nil
}

const storyColumns = `
	s.id, s.user_id, u.nickname, u.avatar, s.image_path, s.caption, s.created_at, s.expires_at,	EXISTS (SELECT 1 FROM story_views v WHERE v.story_id = s.id AND v.viewer_id = ?1),
	(SELECT COUNT(*) FROM story_views v WHERE v.story_id = s.id)`

func scanStories(rows *sql.Rows) ([]Story, error) {
	defer rows.Close()
	list := []Story{}
	for rows.Next() {
		var s Story
		var image string
		if err := rows.Scan(&s.ID, &s.UserID, &s.Nickname, &s.Avatar, &image, &s.Caption,			&s.CreatedAt, &s.ExpiresAt, &s.Viewed, &s.Views); err != nil {
			return nil, err
		}
		s.Image = media.URL(image)
		list = append(list, s)
	}
	return list, rows.Err()
}


func ListStories(me, limit, offset int) ([]StoryGroup, error) {
	c, cancel := ctx()
	defer cancel()
	rows, err := DB.QueryContext(c, `
		SELECT `+storyColumns+`
		FROM stories s JOIN users u ON u.id = s.user_id
		WHERE s.user_id != ?1 AND s.expires_at > ?2
		ORDER BY s.id DESC
		LIMIT ?3 OFFSET ?4`, me, time.Now().UTC(), limit, offset)
	if err != nil {
		return nil, err
	}
	stories, err := scanStories(rows)
	if err != nil {
		return nil, err
	}

	groups := []StoryGroup{}
	index := map[int]int{}      
	for _, s := range stories { 
		i, ok := index[s.UserID]
		if !ok {
			i = len(groups)
			index[s.UserID] = i
			groups = append(groups, StoryGroup{UserID: s.UserID, Nickname: s.Nickname, Avatar: s.Avatar, AllViewed: true})		}
		groups[i].Stories = append(groups[i].Stories, s)
		if !s.Viewed {
			groups[i].AllViewed = false
		}
	}
	for i := range groups {
		st := groups[i].Stories
		for a, b := 0, len(st)-1; a < b; a, b = a+1, b-1 {
			st[a], st[b] = st[b], st[a]
		}
	}
	return groups, nil
}

func ListMyStories(me int) ([]Story, error) {
	c, cancel := ctx()
	defer cancel()
	rows, err := DB.QueryContext(c, `
		SELECT `+storyColumns+`
		FROM stories s JOIN users u ON u.id = s.user_id
		WHERE s.user_id = ?1 AND s.expires_at > ?2
		ORDER BY s.id`, me, time.Now().UTC())
	if err != nil {
		return nil, err
	}
	return scanStories(rows)
}


func GetActiveStory(id int) (ownerID int, err error) {
	c, cancel := ctx()
	defer cancel()
	err = DB.QueryRowContext(c,
		`SELECT user_id FROM stories WHERE id = ? AND expires_at > ?`, id, time.Now().UTC()).Scan(&ownerID)
	return
}

func RecordStoryView(storyID, viewer int) (bool, error) {
	c, cancel := ctx()
	defer cancel()
	res, err := DB.ExecContext(c,
		`INSERT OR IGNORE INTO story_views (story_id, viewer_id) VALUES (?, ?)`, storyID, viewer)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}

func StoryViewCount(storyID int) (int, error) {
	c, cancel := ctx()
	defer cancel()
	var n int
	err := DB.QueryRowContext(c, `SELECT COUNT(*) FROM story_views WHERE story_id = ?`, storyID).Scan(&n)
	return n, err
}

func StoryViews(storyID int) ([]StoryView, error) {
	c, cancel := ctx()
	defer cancel()
	rows, err := DB.QueryContext(c, `
		SELECT v.viewer_id, u.nickname, v.viewed_at
		FROM story_views v JOIN users u ON u.id = v.viewer_id
		WHERE v.story_id = ?
		ORDER BY v.viewed_at DESC, v.viewer_id`, storyID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []StoryView{}
	for rows.Next() {
		var v StoryView
		if err := rows.Scan(&v.UserID, &v.Nickname, &v.ViewedAt); err != nil {
			return nil, err
		}
		list = append(list, v)
	}
	return list, rows.Err()
}


func DeleteStory(id, userID int) (string, error) {
	c, cancel := ctx()
	defer cancel()
	var name string
	err := DB.QueryRowContext(c,
		`DELETE FROM stories WHERE id = ? AND user_id = ? RETURNING image_path`, id, userID).Scan(&name)
	return name, err
}

func DeleteExpiredStories() (files []string, ids []int, err error) {
	c, cancel := ctx()
	defer cancel()
	rows, err := DB.QueryContext(c,
		`DELETE FROM stories WHERE expires_at <= ? RETURNING id, image_path`, time.Now().UTC())
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id int
		var f string
		if err := rows.Scan(&id, &f); err != nil {
			return nil, nil, err
		}
		ids = append(ids, id)
		files = append(files, f)
	}
	return files, ids, rows.Err()
}
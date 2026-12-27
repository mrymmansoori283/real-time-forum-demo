package ws

import (
	"log"
	"time"

	"real-time-forum/db"
)

func NotifyNewPost(actorID, postID int, title string) {
	nick, err := db.UserNickname(actorID)
	if err != nil {
		log.Println("ws: notify new post:", err)
		return
	}
	Broadcast(NewEvent(TypeNotification, Notification{
		Kind:      NoteNewPost,
		ActorID:   actorID,
		Nickname:  nick,
		PostID:    postID,
		Title:     title,
		CreatedAt: time.Now().UTC(),
	}))
}

func NotifyGroupMemberJoined(groupID, userID int) {
	notifyGroup(Notification{Kind: NoteGroupMember, GroupID: groupID, ActorID: userID})
}

func notifyGroup(n Notification) {
	nick, err := db.UserNickname(n.ActorID)
	if err != nil {
		log.Println("ws: notify group (user):", err)
		return
	}
	name, err := db.GroupName(n.GroupID)
	if err != nil {
		log.Println("ws: notify group (group):", err)
		return
	}
	members, err := db.GroupMemberIDs(n.GroupID)
	if err != nil {
		log.Println("ws: notify group (members):", err)
		return
	}
	n.Nickname, n.GroupName, n.CreatedAt = nick, name, time.Now().UTC()

	ev := NewEvent(TypeNotification, n)
	for _, uid := range members {
		if uid != n.ActorID {
			SendToUser(uid, ev)
		}
	}
}

func NotifyAddedToGroup(groupID, adminID, userID int) {
	nick, err := db.UserNickname(adminID)
	if err != nil {
		log.Println("ws: notify added (admin):", err)
		return
	}
	name, err := db.GroupName(groupID)
	if err != nil {
		log.Println("ws: notify added (group):", err)
		return
	}
	SendToUser(userID, NewEvent(TypeNotification, Notification{
		Kind:      NoteGroupAdded,
		ActorID:   adminID,
		Nickname:  nick,
		GroupID:   groupID,
		GroupName: name,
		CreatedAt: time.Now().UTC(),
	}))
}

func NotifyJoinRequest(groupID, userID int) {
	adminID, err := db.GroupAdminID(groupID)
	if err != nil {
		log.Println("ws: notify join request (admin):", err)
		return
	}
	nick, err := db.UserNickname(userID)
	if err != nil {
		log.Println("ws: notify join request (user):", err)
		return
	}
	name, err := db.GroupName(groupID)
	if err != nil {
		log.Println("ws: notify join request (group):", err)
		return
	}
	SendToUser(adminID, NewEvent(TypeNotification, Notification{
		Kind:      NoteJoinRequest,
		ActorID:   userID,
		Nickname:  nick,
		GroupID:   groupID,
		GroupName: name,
		CreatedAt: time.Now().UTC(),
	}))
}

func NotifyJoinRejected(groupID, adminID, userID int) {
	nick, err := db.UserNickname(adminID)
	if err != nil {
		log.Println("ws: notify rejected (admin):", err)
		return
	}
	name, err := db.GroupName(groupID)
	if err != nil {
		log.Println("ws: notify rejected (group):", err)
		return
	}
	SendToUser(userID, NewEvent(TypeNotification, Notification{
		Kind:      NoteJoinRejected,
		ActorID:   adminID,
		Nickname:  nick,
		GroupID:   groupID,
		GroupName: name,
		CreatedAt: time.Now().UTC(),
	}))
}
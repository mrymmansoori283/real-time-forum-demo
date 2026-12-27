package ws

import (
	"database/sql"
	"encoding/json"
	"errors"
	"log"

	"real-time-forum/db"
)

const (
	TypeGroupCandidates  = "group_candidates"   
	TypeGroupAddMember   = "group_add_member"  
	TypeGroupMemberAdded = "group_member_added" 
)

type groupCandidatesIn struct {
	GroupID int `json:"group_id"`
}

type groupCandidatesOut struct {
	GroupID int                 `json:"group_id"`
	Users   []db.GroupCandidate `json:"users"`
}

type groupAddMemberIn struct {
	GroupID int `json:"group_id"`
	UserID  int `json:"user_id"`
}

type groupMemberAddedOut struct {
	GroupID  int    `json:"group_id"`
	UserID   int    `json:"user_id"`
	Nickname string `json:"nickname"`
}

func requireGroupAdmin(c *Client, groupID int) bool {
	if groupID <= 0 {
		c.Send(errorEvent("invalid group"))
		return false
	}
	exists, role, err := db.GroupMembership(groupID, c.userID)
	switch {
	case err != nil:
		log.Println("ws: group admin check:", err)
		c.Send(errorEvent("server error"))
	case !exists:
		c.Send(errorEvent("group not found"))
	case role != "admin":
		c.Send(errorEvent("only the group admin can do this"))
	default:
		return true
	}
	return false
}

func sendGroupCandidates(adminID, groupID int) {
	users, err := db.GroupCandidates(groupID)
	if err != nil {
		log.Println("ws: group candidates:", err)
		return
	}
	for i := range users {
		users[i].Online = IsOnline(users[i].ID)
	}
	SendToUser(adminID, NewEvent(TypeGroupCandidates, groupCandidatesOut{GroupID: groupID, Users: users}))
}

func handleGroupCandidates(c *Client, raw json.RawMessage) {
	var in groupCandidatesIn
	if !decode(c, raw, &in) || !requireGroupAdmin(c, in.GroupID) {
		return
	}
	sendGroupCandidates(c.userID, in.GroupID)
}

func handleGroupAddMember(c *Client, raw json.RawMessage) {
	var in groupAddMemberIn
	if !decode(c, raw, &in) || !requireGroupAdmin(c, in.GroupID) {
		return
	}
	if in.UserID <= 0 {
		c.Send(errorEvent("invalid user"))
		return
	}

	nick, err := db.UserNickname(in.UserID)
	if errors.Is(err, sql.ErrNoRows) {
		c.Send(errorEvent("user not found"))
		return
	}
	if err != nil {
		log.Println("ws: add member (user):", err)
		c.Send(errorEvent("server error"))
		return
	}

	switch err := db.AddGroupMember(in.GroupID, in.UserID); {
	case errors.Is(err, db.ErrAlreadyMember):
		c.Send(errorEvent("that user is already in the group"))
		sendGroupCandidates(c.userID, in.GroupID)
		return
	case err != nil:
		log.Println("ws: add member (insert):", err)
		c.Send(errorEvent("could not add the user"))
		return
	}

	NotifyGroupMemberJoined(in.GroupID, in.UserID)  
	NotifyAddedToGroup(in.GroupID, c.userID, in.UserID) 

	SendToUser(c.userID, NewEvent(TypeGroupMemberAdded, groupMemberAddedOut{
		GroupID: in.GroupID, UserID: in.UserID, Nickname: nick,
	}))
	sendGroupCandidates(c.userID, in.GroupID) 
}
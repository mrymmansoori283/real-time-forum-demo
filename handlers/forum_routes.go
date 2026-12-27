package handlers

import (
	"net/http"

	"real-time-forum/middleware"
)

func RegisterForumRoutes(mux *http.ServeMux) {
	route := func(pattern string, h http.HandlerFunc) {
		mux.HandleFunc(pattern, middleware.Auth(h))
	}

	route("GET /api/categories", Categories)
	route("POST /api/posts", CreatePost)
	route("GET /api/posts", Posts)
	route("POST /api/posts/{id}/comments", CreateComment)
	route("GET /api/posts/{id}/comments", Comments)

	route("PUT /api/posts/{id}", UpdatePost)
	route("DELETE /api/posts/{id}", DeletePost)
	route("POST /api/posts/{id}/reactions", AddPostReaction)
	route("DELETE /api/posts/{id}/reactions", RemovePostReaction)
	route("PUT /api/comments/{id}", UpdateComment)
	route("DELETE /api/comments/{id}", DeleteComment)
	route("POST /api/comments/{id}/reactions", AddCommentReaction)
	route("DELETE /api/comments/{id}/reactions", RemoveCommentReaction)

	route("POST /api/groups", CreateGroup)
	route("GET /api/groups", Groups)
	route("GET /api/groups/{id}", GetGroup)
	route("PUT /api/groups/{id}", UpdateGroup)
	route("DELETE /api/groups/{id}", DeleteGroup)
	route("POST /api/groups/{id}/join", JoinGroup)
	route("DELETE /api/groups/{id}/join", CancelJoinRequest)
	route("GET /api/groups/{id}/requests", GroupRequests)
	route("POST /api/groups/{id}/requests/{userId}/approve", ApproveJoinRequest)
	route("DELETE /api/groups/{id}/requests/{userId}", RejectJoinRequest)
	route("POST /api/groups/{id}/leave", LeaveGroup)
	route("DELETE /api/groups/{id}/members/{userId}", RemoveGroupMember)

	route("GET /api/groups/{id}/messages", GroupMessages)
}
package ws

import (
	"log"
	"net/http"
	"net/url"

	"github.com/gorilla/websocket"

	"real-time-forum/middleware"
)

var upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin: func(r *http.Request) bool {
		origin := r.Header.Get("Origin")
		if origin == "" {
			return true 
		}
		u, err := url.Parse(origin)
		return err == nil && u.Host == r.Host
	},
}

func ServeWS(w http.ResponseWriter, r *http.Request) {
	userID := middleware.UserID(r)

	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Println("ws upgrade failed:", err)
		return
	}

	HandleConnection(userID, conn) 
}
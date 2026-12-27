package main

import (
	"log"
	"net/http"
	"time"

	"real-time-forum/db"
	"real-time-forum/handlers"
	"real-time-forum/media"
	"real-time-forum/middleware"
	"real-time-forum/ws"
)

func main() {
	if err := db.InitDB("forum.db", "db/schema.sql"); err != nil {
		log.Fatal(err)
	}
	db.StartSessionCleanup(time.Hour)

	if err := media.Init(); err != nil {
		log.Fatal(err)
	}
	handlers.StartStoryCleanup(10 * time.Minute)

	ws.Start()

	http.Handle("/static/", noCache(http.StripPrefix("/static/", http.FileServer(http.Dir("static")))))
	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache") 
		http.ServeFile(w, r, "static/index.html")
	})

	http.HandleFunc("/api/register", handlers.Register)
	http.HandleFunc("/api/login", handlers.Login)
	http.HandleFunc("/api/me", middleware.Auth(handlers.Me))
	http.HandleFunc("/api/logout", handlers.Logout)
	http.HandleFunc("POST /api/me/avatar", middleware.Auth(handlers.UploadAvatar))
	http.HandleFunc("DELETE /api/me/avatar", middleware.Auth(handlers.DeleteAvatar))
	http.HandleFunc("/ws", middleware.Auth(ws.ServeWS))

	http.HandleFunc("GET /api/users", middleware.Auth(handlers.Users))
	http.HandleFunc("GET /api/messages/{userId}", middleware.Auth(handlers.Messages))

	http.HandleFunc("POST /api/upload", middleware.Auth(handlers.Upload))
	http.HandleFunc("GET /uploads/{name}", middleware.Auth(handlers.ServeUpload))

	http.HandleFunc("DELETE /api/messages/{id}", middleware.Auth(handlers.DeleteMessage))
	http.HandleFunc("POST /api/messages/{id}/reactions", middleware.Auth(handlers.AddReaction))
	http.HandleFunc("DELETE /api/messages/{id}/reactions", middleware.Auth(handlers.RemoveReaction))

	http.HandleFunc("POST /api/stories", middleware.Auth(handlers.CreateStory))
	http.HandleFunc("GET /api/stories", middleware.Auth(handlers.ListStories))
	http.HandleFunc("GET /api/stories/mine", middleware.Auth(handlers.MyStories))
	http.HandleFunc("POST /api/stories/{id}/view", middleware.Auth(handlers.ViewStory))
	http.HandleFunc("GET /api/stories/{id}/views", middleware.Auth(handlers.StoryViews))
	http.HandleFunc("DELETE /api/stories/{id}", middleware.Auth(handlers.DeleteStory))

	handlers.RegisterForumRoutes(http.DefaultServeMux)

	log.Println("Listening on http://localhost:8080")
	log.Fatal(http.ListenAndServe(":8080", nil))
}

func noCache(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		next.ServeHTTP(w, r)
	})
}

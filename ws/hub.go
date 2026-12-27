package ws

import (
	"log"
	"sync"
)

type Hub struct {
	mu         sync.RWMutex
	clients    map[int]map[*Client]struct{}
	register   chan *Client
	unregister chan *Client
	broadcast  chan []byte
}

func NewHub() *Hub {
	return &Hub{
		clients:    make(map[int]map[*Client]struct{}),
		register:   make(chan *Client),
		unregister: make(chan *Client),
		broadcast:  make(chan []byte, 256),
	}
}

func (h *Hub) Run() {
	for {
		select {
		case c := <-h.register:
			h.mu.Lock()
			set := h.clients[c.userID]
			firstTab := len(set) == 0
			if firstTab {
				set = make(map[*Client]struct{})
				h.clients[c.userID] = set
			}
			set[c] = struct{}{}
			h.mu.Unlock()

			if firstTab { 
				h.announceStatus(c, true)
			}

		case c := <-h.unregister:
			lastTab := false
			h.mu.Lock()
			if set, ok := h.clients[c.userID]; ok {
				if _, ok := set[c]; ok {
					delete(set, c)
					close(c.send) 
					if len(set) == 0 {
						delete(h.clients, c.userID)
						lastTab = true
					}
				}
			}
			h.mu.Unlock()

			if lastTab { 
				h.announceStatus(c, false)
			}

		case data := <-h.broadcast:
			h.sendToAll(data)
		}
	}
}

func (h *Hub) announceStatus(c *Client, online bool) {
	ev := NewEvent("status", map[string]any{
		"user_id":  c.userID,
		"nickname": c.nickname,
		"online":   online,
	})
	h.sendToAll(ev.bytes())
}


func (h *Hub) SendToUser(userID int, ev Event) int {
	data := ev.bytes()
	if data == nil {
		return 0
	}
	h.mu.RLock()
	defer h.mu.RUnlock()
	n := 0
	for c := range h.clients[userID] {
		if h.deliver(c, data) {
			n++
		}
	}
	return n
}

func (h *Hub) Broadcast(ev Event) {
	if data := ev.bytes(); data != nil {
		h.broadcast <- data
	}
}

func (h *Hub) sendToAll(data []byte) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for _, set := range h.clients {
		for c := range set {
			h.deliver(c, data)
		}
	}
}

func (h *Hub) deliver(c *Client, data []byte) bool {
	select {
	case c.send <- data:
		return true
	default:
		log.Printf("ws: user %d is too slow, closing connection", c.userID)
		c.conn.Close()
		return false
	}
}

func (h *Hub) IsOnline(userID int) bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.clients[userID]) > 0
}

func (h *Hub) DisconnectUser(userID int) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for c := range h.clients[userID] {
		c.conn.Close()
	}
}

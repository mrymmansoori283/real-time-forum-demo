package ws

import (
	"encoding/json"
	"fmt"
	"log"
	"sync"
)

type HandlerFunc func(c *Client, payload json.RawMessage)

var (
	handlersMu sync.RWMutex
	handlers   = map[string]HandlerFunc{}
)

func Handle(eventType string, h HandlerFunc) {
	handlersMu.Lock()
	defer handlersMu.Unlock()
	if _, taken := handlers[eventType]; taken {
		panic(fmt.Sprintf("ws: event type %q is already registered", eventType))
	}
	handlers[eventType] = h
}

func dispatch(c *Client, ev Event) {
	handlersMu.RLock()
	h, ok := handlers[ev.Type]
	handlersMu.RUnlock()
	if !ok {
		c.Send(errorEvent(fmt.Sprintf("unknown event type: %.40s", ev.Type)))
		return
	}

	defer func() {
		if r := recover(); r != nil {
			log.Printf("ws: handler %q panicked for user %d: %v", ev.Type, c.userID, r)
			c.Send(errorEvent("server error"))
		}
	}()
	h(c, ev.Payload)
}

func decode(c *Client, raw json.RawMessage, dst any) bool {
	if len(raw) == 0 || json.Unmarshal(raw, dst) != nil {
		c.Send(errorEvent("invalid payload"))
		return false
	}
	return true
}

func init() {
	Handle(TypeTyping, handleTyping)
	Handle(TypeGroupMessage, handleGroupMessage)
	Handle(TypeGroupCandidates, handleGroupCandidates)
	Handle(TypeGroupAddMember, handleGroupAddMember)
}

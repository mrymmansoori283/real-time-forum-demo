package ws

import (
	"encoding/json"
	"sync"
	"time"
)

const typingInterval = 2 * time.Second

type typingKey struct{ from, to int }

type typingEntry struct {
	at time.Time
	on bool
}

var (
	typingMu    sync.Mutex
	typingState = map[typingKey]typingEntry{}
	now         = time.Now 
)

func allowTyping(from, to int, typing bool) bool {
	typingMu.Lock()
	defer typingMu.Unlock()

	t := now()
	k := typingKey{from, to}
	e, seen := typingState[k]

	if !typing {
		if !seen || !e.on {
			return false
		}
		delete(typingState, k)
		return true
	}

	if seen && e.on && t.Sub(e.at) < typingInterval {
		return false
	}
	typingState[k] = typingEntry{at: t, on: true}

	if len(typingState) > 1024 { 
		for key, v := range typingState {
			if t.Sub(v.at) > time.Minute {
				delete(typingState, key)
			}
		}
	}
	return true
}

func handleTyping(c *Client, raw json.RawMessage) {
	var in typingIn
	if !decode(c, raw, &in) {
		return
	}
	if in.To <= 0 || in.To == c.userID {
		c.Send(errorEvent("invalid typing target"))
		return
	}
	if !allowTyping(c.userID, in.To, in.Typing) {
		return 
	}
	SendToUser(in.To, NewEvent(TypeTyping, typingOut{
		From:     c.userID,
		Nickname: c.nickname,
		Typing:   in.Typing,
	}))
}
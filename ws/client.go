package ws

import (
	"encoding/json"
	"log"
	"time"

	"github.com/gorilla/websocket"

	"real-time-forum/db"
)

const (
	writeWait      = 10 * time.Second   
	pongWait       = 60 * time.Second    
	pingPeriod     = (pongWait * 9) / 10 
	maxMessageSize = 8 * 1024            
	sendBuffer     = 256                 
)

type Client struct {
	hub      *Hub
	userID   int
	nickname string
	conn     *websocket.Conn
	send     chan []byte 
}

func HandleConnection(userID int, conn *websocket.Conn) {
	nickname, err := db.UserNickname(userID)
	if err != nil {
		log.Printf("ws: unknown user %d: %v", userID, err)
		conn.Close()
		return
	}

	c := &Client{
		hub:      DefaultHub,
		userID:   userID,
		nickname: nickname,
		conn:     conn,
		send:     make(chan []byte, sendBuffer),
	}
	c.hub.register <- c

	go c.writePump() 
	c.readPump()     
}

func (c *Client) Send(ev Event) {
	data := ev.bytes()
	if data == nil {
		return
	}
	select {
	case c.send <- data:
	default:
		c.conn.Close()
	}
}

func (c *Client) readPump() {
	defer func() {
		c.hub.unregister <- c
		c.conn.Close()
	}()

	c.conn.SetReadLimit(maxMessageSize)
	c.conn.SetReadDeadline(time.Now().Add(pongWait))
	c.conn.SetPongHandler(func(string) error {
		c.conn.SetReadDeadline(time.Now().Add(pongWait))
		return nil
	})

	for {
		_, data, err := c.conn.ReadMessage()
		if err != nil {
			if websocket.IsUnexpectedCloseError(err, websocket.CloseGoingAway, websocket.CloseNormalClosure) {
				log.Printf("ws: user %d read error: %v", c.userID, err)
			}
			return
		}
		var ev Event
		if err := json.Unmarshal(data, &ev); err != nil || ev.Type == "" {
			c.Send(errorEvent("invalid event"))
			continue
		}
		dispatch(c, ev)
	}
}

func (c *Client) writePump() {
	ticker := time.NewTicker(pingPeriod)
	defer func() {
		ticker.Stop()
		c.conn.Close()
	}()

	for {
		select {
		case data, ok := <-c.send:
			c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if !ok { 
				c.conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}
			if err := c.conn.WriteMessage(websocket.TextMessage, data); err != nil {
				return
			}
		case <-ticker.C:
			c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}
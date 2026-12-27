package ws

var DefaultHub = NewHub()

func Start() { go DefaultHub.Run() }

func SendToUser(userID int, ev Event) int { return DefaultHub.SendToUser(userID, ev) }

func Broadcast(ev Event) { DefaultHub.Broadcast(ev) }

func IsOnline(userID int) bool { return DefaultHub.IsOnline(userID) }

func DisconnectUser(userID int) { DefaultHub.DisconnectUser(userID) }
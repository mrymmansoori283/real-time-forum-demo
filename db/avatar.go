package db

func GetAvatar(userID int) (string, error) {
	c, cancel := ctx()
	defer cancel()
	var avatar string
	err := DB.QueryRowContext(c, `SELECT avatar FROM users WHERE id = ?`, userID).Scan(&avatar)
	return avatar, err
}

func SetAvatar(userID int, url string) error {
	c, cancel := ctx()
	defer cancel()
	_, err := DB.ExecContext(c, `UPDATE users SET avatar = ? WHERE id = ?`, url, userID)
	return err
}

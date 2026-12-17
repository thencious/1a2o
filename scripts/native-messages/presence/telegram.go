package connector

import (
	"go.mau.fi/mautrix-telegram/pkg/gotd/tg"
	"strconv"
	"time"
)

func (tc *TelegramClient) observeContactPresence(u *tg.UpdateUserStatus) {
	id := strconv.FormatInt(u.UserID, 10)
	switch state := u.Status.(type) {
	case *tg.UserStatusOnline:
		tc.contactPresence.update(id, "online", time.Until(time.Unix(int64(state.Expires), 0)))
	case *tg.UserStatusOffline:
		tc.contactPresence.update(id, "offline", 15*time.Minute)
	default:
		tc.contactPresence.update(id, "", 0)
	}
}
func (tc *TelegramClient) contactStatuses(ids []string) map[string]string {
	out, _ := tc.contactPresence.read(ids, false)
	return out
}

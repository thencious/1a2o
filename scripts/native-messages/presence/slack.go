package connector

import (
	"context"
	"errors"
	"github.com/slack-go/slack"
	"go.mau.fi/mautrix-slack/pkg/slackid"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"time"
)

func (s *SlackClient) contactStatuses(ids []string) map[string]string {
	client := s.Client
	if client == nil {
		return map[string]string{}
	}
	out, next := s.contactPresence.read(ids, true)
	team, user := slackid.ParseUserID(networkid.UserID(next))
	if user != "" && team == s.TeamID {
		go func() {
			ctx, cancel := context.WithTimeout(s.Main.br.BackgroundCtx, 5*time.Second)
			defer cancel()
			resp, err := client.GetUserPresenceContext(ctx, user)
			var limit *slack.RateLimitedError
			if errors.As(err, &limit) {
				s.contactPresence.Lock()
				s.contactPresence.nextWatch = time.Now().Add(limit.RetryAfter)
				s.contactPresence.Unlock()
			}
			if err != nil || resp == nil {
				return
			}
			switch resp.Presence {
			case "active":
				s.contactPresence.update(next, "online", 2*time.Minute)
			case "away":
				s.contactPresence.update(next, "away", 2*time.Minute)
			}
		}()
	}
	return out
}

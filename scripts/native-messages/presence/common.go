package connector

import (
	"encoding/json"
	"net/http"
	"sync"
	"time"

	"maunium.net/go/mautrix/bridgev2"
)

// Each login owns its cache. No status is persisted or inferred from silence.
type contactPresence struct {
	sync.Mutex
	users     map[string]presenceReading
	nextWatch time.Time
}

type presenceReading struct {
	status     string
	expires    time.Time
	watchAfter time.Time
}

func (p *contactPresence) reset() {
	p.Lock()
	defer p.Unlock()
	p.users = nil
	p.nextWatch = time.Time{}
}

func (p *contactPresence) update(id, status string, lifetime time.Duration) {
	if id == "" {
		return
	}
	p.Lock()
	defer p.Unlock()
	if p.users == nil {
		p.users = make(map[string]presenceReading)
	}
	entry := p.users[id]
	entry.status, entry.expires = status, time.Now().Add(lifetime)
	p.users[id] = entry
}

type presenceSession interface {
	contactStatuses([]string) map[string]string
}

func registerContactPresence(b *bridgev2.Bridge) {
	c, ok := b.Matrix.(bridgev2.MatrixConnectorWithProvisioning)
	if !ok {
		return
	}
	p := c.GetProvisioning()
	if p == nil || p.GetRouter() == nil {
		return
	}
	p.GetRouter().HandleFunc("POST /v3/contact-presence", func(w http.ResponseWriter, r *http.Request) {
		login := p.GetLoginForRequest(w, r)
		if login == nil {
			return
		}
		var query struct {
			IDs []string `json:"ids"`
		}
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&query) != nil || len(query.IDs) > 128 {
			http.Error(w, "Invalid contact list", http.StatusBadRequest)
			return
		}
		data := map[string]string{}
		if session, ok := login.Client.(presenceSession); ok && login.Client.IsLoggedIn() {
			data = session.contactStatuses(query.IDs)
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		json.NewEncoder(w).Encode(data)
	})
}

func (p *contactPresence) read(ids []string, watch bool) (map[string]string, string) {
	p.Lock()
	defer p.Unlock()
	now := time.Now()
	out := make(map[string]string)
	next := ""
	if p.users == nil {
		p.users = make(map[string]presenceReading)
	}
	for _, id := range ids {
		entry := p.users[id]
		if now.Before(entry.expires) && entry.status != "" {
			out[id] = entry.status
		}
		if watch && !now.Before(p.nextWatch) && !now.Before(entry.watchAfter) && (next == "" || entry.watchAfter.Before(p.users[next].watchAfter)) {
			next = id
		}
	}
	if next != "" {
		entry := p.users[next]
		entry.watchAfter = now.Add(2 * time.Minute)
		p.users[next] = entry
		p.nextWatch = now.Add(3 * time.Second)
	}
	for id, entry := range p.users {
		if !now.Before(entry.expires) && !now.Before(entry.watchAfter.Add(30*time.Minute)) {
			delete(p.users, id)
		}
	}
	return out, next
}

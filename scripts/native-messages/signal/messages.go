package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"go.mau.fi/util/ptr"
	b "maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/database"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/bridgev2/simplevent"
	"maunium.net/go/mautrix/event"
)

type attachment struct {
	ContentType, Filename, ID string
	Size                      int
}
type dataMessage struct {
	Timestamp        int64
	Message          string
	GroupInfo        *struct{ GroupID string }
	ExpiresInSeconds int
	ViewOnce         bool
	Attachments      []attachment
	Quote            *struct {
		ID                       int64
		AuthorUuid, AuthorNumber string
	}
	Reaction *struct {
		Emoji, TargetAuthorUuid, TargetAuthorNumber string
		TargetSentTimestamp                         int64
		IsRemove                                    bool
	}
	RemoteDelete *struct{ TargetTimestamp int64 }
}
type envelope struct {
	SourceUuid, SourceNumber, SourceName string
	Timestamp                            int64
	DataMessage                          *dataMessage
	EditMessage                          *struct {
		TargetSentTimestamp int64
		DataMessage         *dataMessage
	}
	ReceiptMessage *struct {
		IsRead     bool
		Timestamps []int64
	}
	SyncMessage *struct {
		SentMessage *struct {
			dataMessage
			DestinationUuid, DestinationNumber string
		}
	}
}
type address struct {
	UUID, Number, Name, GivenName, FamilyName string
	Profile                                   *struct{ GivenName, FamilyName string }
}

func first(a, b string) string {
	if a != "" {
		return a
	}
	return b
}
func (a address) id() string { return first(a.UUID, a.Number) }
func (a address) name() string {
	if a.Name != "" {
		return a.Name
	}
	if a.Profile != nil {
		if s := strings.TrimSpace(a.Profile.GivenName + " " + a.Profile.FamilyName); s != "" {
			return s
		}
	}
	return first(a.Number, a.UUID)
}
func (c *client) contacts(ctx context.Context) ([]address, error) {
	var list []address
	e := c.call(ctx, "listContacts", map[string]any{}, &list)
	return list, e
}
func (c *client) GetContactList(ctx context.Context) ([]*b.ResolveIdentifierResponse, error) {
	rows, e := c.contacts(ctx)
	if e != nil {
		return nil, e
	}
	out := make([]*b.ResolveIdentifierResponse, 0, len(rows))
	for _, row := range rows {
		if row.id() != "" {
			out = append(out, &b.ResolveIdentifierResponse{UserID: networkid.UserID(row.id()), UserInfo: &b.UserInfo{Name: ptr.Ptr(row.name())}})
		}
	}
	return out, nil
}
func (c *client) GetUserInfo(ctx context.Context, g *b.Ghost) (*b.UserInfo, error) {
	rows, e := c.contacts(ctx)
	if e != nil {
		return nil, e
	}
	for _, r := range rows {
		if r.id() == string(g.ID) || r.Number == string(g.ID) {
			return &b.UserInfo{Name: ptr.Ptr(r.name())}, nil
		}
	}
	return &b.UserInfo{Name: ptr.Ptr(string(g.ID))}, nil
}
func (c *client) GetChatInfo(ctx context.Context, p *b.Portal) (*b.ChatInfo, error) {
	key := string(p.ID)
	kind := database.RoomTypeDM
	title := key
	members := []address{{UUID: c.meta().ACI}}
	if group, ok := strings.CutPrefix(key, "group/"); ok {
		kind = database.RoomTypeGroupDM
		var rows []struct {
			ID, Name string
			Members  []address
		}
		e := c.call(ctx, "listGroups", map[string]any{}, &rows)
		if e != nil {
			return nil, e
		}
		for _, r := range rows {
			if r.ID == group {
				title = r.Name
				members = append(members, r.Members...)
				break
			}
		}
	} else {
		rows, e := c.contacts(ctx)
		if e != nil {
			return nil, e
		}
		members = append(members, address{UUID: key})
		for _, r := range rows {
			if r.id() == key || r.Number == key {
				title = r.name()
				break
			}
		}
	}
	set := map[string]bool{}
	list := &b.ChatMemberList{IsFull: false}
	for _, a := range members {
		id := a.id()
		if id != "" && !set[id] {
			list.Members = append(list.Members, b.ChatMember{EventSender: b.EventSender{IsFromMe: id == c.meta().ACI, Sender: networkid.UserID(id)}, Membership: event.MembershipJoin})
			set[id] = true
		}
	}
	return &b.ChatInfo{Name: ptr.Ptr(title), Type: &kind, Members: list}, nil
}
func (c *client) GetCapabilities(context.Context, *b.Portal) *event.RoomFeatures {
	return &event.RoomFeatures{Reply: event.CapLevelFullySupported, Edit: event.CapLevelFullySupported, Delete: event.CapLevelFullySupported, ReadReceipts: true, Reaction: event.CapLevelFullySupported, ReactionCount: 1}
}
func messageID(sender string, ts int64) networkid.MessageID {
	return networkid.MessageID(sender + "/" + strconv.FormatInt(ts, 10))
}
func splitID(id networkid.MessageID) (string, int64, error) {
	a, s, ok := strings.Cut(string(id), "/")
	if !ok {
		return "", 0, errors.New("Unknown Signal message")
	}
	ts, e := strconv.ParseInt(s, 10, 64)
	return a, ts, e
}
func recipient(key networkid.PortalID) map[string]any {
	if g, ok := strings.CutPrefix(string(key), "group/"); ok {
		return map[string]any{"groupId": []string{g}}
	}
	return map[string]any{"recipient": []string{string(key)}}
}
func (c *client) incoming(raw json.RawMessage) {
	var notice struct {
		Result struct {
			Envelope envelope
			Account  string
		}
	}
	if json.Unmarshal(raw, &notice) != nil {
		return
	}
	env := notice.Result.Envelope
	sender := first(env.SourceUuid, env.SourceNumber)
	target := sender
	data := env.DataMessage
	if env.EditMessage != nil {
		data = env.EditMessage.DataMessage
	}
	outgoing := false
	if sent := env.SyncMessage; sent != nil && sent.SentMessage != nil {
		d := sent.SentMessage
		data = &d.dataMessage
		target = first(d.DestinationUuid, d.DestinationNumber)
		sender = c.meta().ACI
		outgoing = true
	}
	if data != nil && data.GroupInfo != nil && data.GroupInfo.GroupID != "" {
		target = "group/" + data.GroupInfo.GroupID
	}
	if target == "" || sender == "" {
		return
	}
	meta := simplevent.EventMeta{PortalKey: networkid.PortalKey{ID: networkid.PortalID(target), Receiver: c.login.ID}, Timestamp: time.UnixMilli(env.Timestamp), Sender: b.EventSender{Sender: networkid.UserID(sender), IsFromMe: outgoing}, CreatePortal: true}
	if rec := env.ReceiptMessage; rec != nil {
		if !rec.IsRead {
			return
		}
		meta.Type = b.RemoteEventReadReceipt
		for _, ts := range rec.Timestamps {
			c.login.Bridge.QueueRemoteEvent(c.login, &simplevent.Receipt{EventMeta: meta, LastTarget: messageID(c.meta().ACI, ts)})
		}
		return
	}
	if data == nil {
		return
	}
	if edit := env.EditMessage; edit != nil {
		meta.Type = b.RemoteEventEdit
		c.login.Bridge.QueueRemoteEvent(c.login, &simplevent.Message[*dataMessage]{EventMeta: meta, TargetMessage: messageID(sender, edit.TargetSentTimestamp), Data: data, ConvertEditFunc: func(ctx context.Context, p *b.Portal, i b.MatrixAPI, existing []*database.Message, d *dataMessage) (*b.ConvertedEdit, error) {
			if len(existing) == 0 {
				return nil, errors.New("Signal edit target is missing")
			}
			return &b.ConvertedEdit{ModifiedParts: []*b.ConvertedEditPart{{Part: existing[0], Type: event.EventMessage, Content: &event.MessageEventContent{MsgType: event.MsgText, Body: d.Message}}}}, nil
		}})
		return
	}
	if r := data.Reaction; r != nil {
		meta.Type = b.RemoteEventReaction
		if r.IsRemove {
			meta.Type = b.RemoteEventReactionRemove
		}
		c.login.Bridge.QueueRemoteEvent(c.login, &simplevent.Reaction{EventMeta: meta, TargetMessage: messageID(first(r.TargetAuthorUuid, r.TargetAuthorNumber), r.TargetSentTimestamp), Emoji: r.Emoji})
		return
	}
	if del := data.RemoteDelete; del != nil {
		meta.Type = b.RemoteEventMessageRemove
		c.login.Bridge.QueueRemoteEvent(c.login, &simplevent.MessageRemove{EventMeta: meta, TargetMessage: messageID(sender, del.TargetTimestamp)})
		return
	}
	if !data.ViewOnce && data.Message == "" && len(data.Attachments) == 0 {
		return
	}
	meta.Type = b.RemoteEventMessage
	ts := data.Timestamp
	if ts == 0 {
		ts = env.Timestamp
	}
	c.login.Bridge.QueueRemoteEvent(c.login, &simplevent.Message[*dataMessage]{EventMeta: meta, ID: messageID(sender, ts), Data: data, ConvertMessageFunc: c.convert})
}
func (c *client) convert(ctx context.Context, p *b.Portal, intent b.MatrixAPI, d *dataMessage) (*b.ConvertedMessage, error) {
	out := &b.ConvertedMessage{}
	put := func(v *event.MessageEventContent) {
		out.Parts = append(out.Parts, &b.ConvertedMessagePart{ID: networkid.PartID(strconv.Itoa(len(out.Parts))), Type: event.EventMessage, Content: v})
	}
	if d.ViewOnce {
		put(&event.MessageEventContent{MsgType: event.MsgNotice, Body: "View this message in Signal."})
		return out, nil
	}
	if d.ExpiresInSeconds > 0 {
		out.Disappear = database.DisappearingSetting{Type: event.DisappearingTypeAfterRead, Timer: time.Duration(d.ExpiresInSeconds) * time.Second}
	}
	if d.Quote != nil {
		out.ReplyTo = &networkid.MessageOptionalPartID{MessageID: messageID(first(d.Quote.AuthorUuid, d.Quote.AuthorNumber), d.Quote.ID)}
	}
	if d.Message != "" {
		put(&event.MessageEventContent{MsgType: event.MsgText, Body: d.Message})
	}
	for _, a := range d.Attachments {
		if a.ID == "" || a.Size > 50<<20 {
			put(&event.MessageEventContent{MsgType: event.MsgNotice, Body: "Open this attachment in Signal."})
			continue
		}
		var data struct{ Data string }
		if err := c.call(ctx, "getAttachment", map[string]any{"id": a.ID}, &data); err != nil {
			return nil, err
		}
		raw, err := base64.StdEncoding.DecodeString(data.Data)
		if err != nil {
			return nil, err
		}
		kind := event.MsgFile
		if strings.HasPrefix(a.ContentType, "image/") {
			kind = event.MsgImage
		} else if strings.HasPrefix(a.ContentType, "video/") {
			kind = event.MsgVideo
		} else if strings.HasPrefix(a.ContentType, "audio/") {
			kind = event.MsgAudio
		}
		content := &event.MessageEventContent{MsgType: kind, Body: first(a.Filename, "Attachment"), Info: &event.FileInfo{MimeType: a.ContentType, Size: len(raw)}}
		content.URL, content.File, err = intent.UploadMedia(ctx, p.MXID, raw, content.Body, a.ContentType)
		if err != nil {
			return nil, err
		}
		put(content)
	}
	return out, nil
}

type sendResult struct {
	Timestamp int64
	Results   []struct{ Type string }
}

func (r sendResult) check() error {
	for _, v := range r.Results {
		if v.Type != "" && v.Type != "SUCCESS" {
			return errors.New("Signal could not deliver to one or more recipients.")
		}
	}
	return nil
}
func (c *client) HandleMatrixMessage(ctx context.Context, msg *b.MatrixMessage) (*b.MatrixMessageResponse, error) {
	params := recipient(msg.Portal.ID)
	v := msg.Content
	if v.MsgType == event.MsgText || v.MsgType == event.MsgEmote {
		params["message"] = v.Body
	} else {
		data, e := msg.Portal.Bridge.Bot.DownloadMedia(ctx, v.URL, v.File)
		if e != nil {
			return nil, e
		}
		dir, e := os.MkdirTemp("", "1a2o-signal-upload-")
		if e != nil {
			return nil, e
		}
		defer os.Remove(dir)
		name := filepath.Base(first(v.FileName, v.Body))
		if name == "." || name == ".." || name == "" || strings.ContainsAny(name, "/\\:") {
			name = "attachment"
		}
		path := filepath.Join(dir, name)
		if e = os.WriteFile(path, data, 0600); e != nil {
			return nil, e
		}
		defer os.Remove(path)
		params["attachment"] = []string{path}
		if v.FileName != "" && v.Body != v.FileName {
			params["message"] = v.Body
		}
	}
	if msg.ReplyTo != nil {
		author, ts, e := splitID(msg.ReplyTo.ID)
		if e != nil {
			return nil, e
		}
		params["quoteTimestamp"] = ts
		params["quoteAuthor"] = author
	}
	var res sendResult
	if e := c.call(ctx, "send", params, &res); e != nil {
		return nil, e
	}
	if e := res.check(); e != nil {
		return nil, e
	}
	if res.Timestamp <= 0 {
		return nil, errors.New("Signal did not confirm submission")
	}
	return &b.MatrixMessageResponse{DB: &database.Message{ID: messageID(c.meta().ACI, res.Timestamp), SenderID: networkid.UserID(c.meta().ACI), Timestamp: time.UnixMilli(res.Timestamp)}}, nil
}
func (c *client) HandleMatrixEdit(ctx context.Context, msg *b.MatrixEdit) error {
	_, ts, e := splitID(msg.EditTarget.ID)
	if e != nil {
		return e
	}
	args := recipient(msg.Portal.ID)
	args["editTimestamp"] = ts
	args["message"] = msg.Content.Body
	var res sendResult
	if e = c.call(ctx, "send", args, &res); e != nil {
		return e
	}
	return res.check()
}
func (c *client) HandleMatrixMessageRemove(ctx context.Context, msg *b.MatrixMessageRemove) error {
	_, ts, e := splitID(msg.TargetMessage.ID)
	if e != nil {
		return e
	}
	params := recipient(msg.Portal.ID)
	params["targetTimestamp"] = ts
	var res sendResult
	if e = c.call(ctx, "remoteDelete", params, &res); e != nil {
		return e
	}
	return res.check()
}
func (c *client) HandleMatrixReadReceipt(ctx context.Context, msg *b.MatrixReadReceipt) error {
	if msg.ExactMessage == nil {
		return nil
	}
	a, ts, e := splitID(msg.ExactMessage.ID)
	if e != nil || a == c.meta().ACI {
		return e
	}
	return c.call(ctx, "sendReceipt", map[string]any{"recipient": a, "targetTimestamp": ts, "type": "read"}, nil)
}
func (c *client) PreHandleMatrixReaction(_ context.Context, msg *b.MatrixReaction) (b.MatrixReactionPreResponse, error) {
	return b.MatrixReactionPreResponse{SenderID: networkid.UserID(c.meta().ACI), Emoji: msg.Content.RelatesTo.Key, MaxReactions: 1}, nil
}
func (c *client) react(ctx context.Context, p networkid.PortalID, id networkid.MessageID, emoji string, remove bool) error {
	a, ts, e := splitID(id)
	if e != nil {
		return e
	}
	args := recipient(p)
	args["targetAuthor"] = a
	args["targetTimestamp"] = ts
	args["emoji"] = emoji
	args["remove"] = remove
	var res sendResult
	if e = c.call(ctx, "sendReaction", args, &res); e != nil {
		return e
	}
	return res.check()
}
func (c *client) HandleMatrixReaction(ctx context.Context, msg *b.MatrixReaction) (*database.Reaction, error) {
	return &database.Reaction{}, c.react(ctx, msg.Portal.ID, msg.TargetMessage.ID, msg.PreHandleResp.Emoji, false)
}
func (c *client) HandleMatrixReactionRemove(ctx context.Context, msg *b.MatrixReactionRemove) error {
	return c.react(ctx, msg.Portal.ID, msg.TargetReaction.MessageID, msg.TargetReaction.Emoji, true)
}

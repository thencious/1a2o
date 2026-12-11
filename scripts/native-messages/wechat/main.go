// A personal WeChat Web connection for accounts eligible for browser login.
package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	wx "github.com/eatmoreapple/openwechat"
	"go.mau.fi/util/configupgrade"
	"go.mau.fi/util/ptr"
	b "maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/database"
	"maunium.net/go/mautrix/bridgev2/matrix/mxmain"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/bridgev2/simplevent"
	"maunium.net/go/mautrix/bridgev2/status"
	"maunium.net/go/mautrix/event"
)

type connector struct{ br *b.Bridge }
type credentials struct{ Session []byte }

// HotLogin reads the previous snapshot once. Subsequent writes replace it.
type sessionStore struct {
	*bytes.Reader
	login *b.UserLogin
}

func (s *sessionStore) Write(data []byte) (int, error) {
	meta := s.login.Metadata.(*credentials)
	next := bytes.Clone(data)
	if bytes.Equal(meta.Session, next) {
		return len(data), nil
	}
	previous := meta.Session
	meta.Session = next
	if err := s.login.Save(context.Background()); err != nil {
		meta.Session = previous
		return 0, err
	}
	return len(data), nil
}

func (c *connector) Init(br *b.Bridge)           { c.br = br }
func (c *connector) Start(context.Context) error { return nil }
func (c *connector) GetName() b.BridgeName {
	return b.BridgeName{DisplayName: "WeChat", NetworkID: "wechat", NetworkURL: "https://wx.qq.com", BeeperBridgeType: "1a2o/wechat", DefaultPort: 29427}
}
func (c *connector) GetDBMetaTypes() database.MetaTypes {
	return database.MetaTypes{UserLogin: func() any { return &credentials{} }}
}
func (c *connector) GetCapabilities() *b.NetworkGeneralCapabilities {
	return &b.NetworkGeneralCapabilities{}
}
func (c *connector) GetBridgeInfoVersion() (int, int)                 { return 1, 1 }
func (c *connector) GetConfig() (string, any, configupgrade.Upgrader) { return "", nil, nil }
func (c *connector) GetLoginFlows() []b.LoginFlow {
	return []b.LoginFlow{{ID: "qr", Name: "Scan with WeChat", Description: "Requires an account eligible for WeChat Web."}}
}
func (c *connector) CreateLogin(_ context.Context, u *b.User, flow string) (b.LoginProcess, error) {
	if flow != "qr" {
		return nil, errors.New("Unknown WeChat sign-in method")
	}
	return &pairing{user: u}, nil
}
func (c *connector) LoadUserLogin(_ context.Context, u *b.UserLogin) error {
	u.Client = &client{login: u}
	return nil
}

type pairing struct {
	user   *b.User
	uuid   string
	mu     sync.Mutex
	cancel context.CancelFunc
	closed bool
}

func (p *pairing) Start(ctx context.Context) (*b.LoginStep, error) {
	bot := wx.DefaultBot(wx.Normal)
	defer bot.Exit()
	uuid, err := bot.Caller.GetLoginUUID(ctx)
	if err != nil {
		return nil, errors.New("WeChat could not generate a QR code. Try again.")
	}
	p.uuid = uuid
	return &b.LoginStep{Type: b.LoginStepTypeDisplayAndWait, StepID: "1a2o.wechat.qr", Instructions: "Scan with WeChat and approve Web WeChat on your phone.", DisplayAndWaitParams: &b.LoginDisplayAndWaitParams{Type: b.LoginDisplayTypeQR, Data: "https://login.weixin.qq.com/l/" + uuid}}, nil
}
func (p *pairing) Wait(ctx context.Context) (*b.LoginStep, error) {
	life, cancel := context.WithCancel(context.Background())
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		cancel()
		return nil, context.Canceled
	}
	p.cancel = cancel
	p.mu.Unlock()
	bot := wx.DefaultBot(wx.Normal, wx.WithUUIDOption(p.uuid), wx.WithContextOption(life))
	bot.UUIDCallback = nil
	bot.SyncCheckCallback = nil
	done := make(chan error, 1)
	go func() { done <- bot.Login() }()
	select {
	case <-ctx.Done():
		cancel()
		return nil, ctx.Err()
	case err := <-done:
		if err != nil {
			cancel()
			return nil, errors.New("WeChat declined browser sign-in or the code expired. Check the message on your phone.")
		}
	}
	u, err := bot.GetCurrentUser()
	if err != nil {
		cancel()
		return nil, err
	}
	var store bytes.Buffer
	if err = bot.DumpTo(&store); err != nil {
		cancel()
		return nil, err
	}
	id := networkid.UserLoginID(strconv.FormatInt(int64(bot.Storage.LoginInfo.WxUin), 10))
	ul, err := p.user.NewLogin(ctx, &database.UserLogin{ID: id, RemoteName: u.NickName, Metadata: &credentials{Session: store.Bytes()}}, &b.NewLoginParams{
		LoadUserLogin: func(_ context.Context, ul *b.UserLogin) error {
			cl := &client{login: ul}
			ul.Client = cl
			cl.attach(bot)
			return nil
		},
	})
	if err != nil {
		cancel()
		return nil, err
	}
	p.mu.Lock()
	p.cancel = nil
	p.mu.Unlock()
	ul.BridgeState.Send(status.BridgeState{StateEvent: status.StateConnected})
	return &b.LoginStep{Type: b.LoginStepTypeComplete, StepID: "1a2o.wechat.connected", CompleteParams: &b.LoginCompleteParams{UserLogin: ul, UserLoginID: ul.ID}}, nil
}
func (p *pairing) Cancel() {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.closed = true
	if p.cancel != nil {
		p.cancel()
	}
}

type client struct {
	login *b.UserLogin
	mu    sync.RWMutex
	bot   *wx.Bot
}

func (c *client) attach(bot *wx.Bot) {
	c.mu.Lock()
	c.bot = bot
	c.mu.Unlock()
	bot.MessageHandler = c.incoming
	if owner, err := bot.GetCurrentUser(); err == nil {
		recent := append(wx.Members(nil), owner.ContactList()...)
		go func() {
			for _, person := range recent {
				if person == nil || !(person.IsFriend() || person.IsGroup()) {
					continue
				}
				key := networkid.PortalKey{ID: networkid.PortalID(person.UserName), Receiver: c.login.ID}
				c.login.Bridge.QueueRemoteEvent(c.login, &simplevent.ChatResync{EventMeta: simplevent.EventMeta{Type: b.RemoteEventChatResync, PortalKey: key, CreatePortal: true}, GetChatInfoFunc: c.GetChatInfo})
			}
		}()
	}
	go func() {
		_ = bot.Block()
		c.mu.Lock()
		active := c.bot == bot
		if active {
			c.bot = nil
		}
		c.mu.Unlock()
		if active {
			c.login.BridgeState.Send(status.BridgeState{StateEvent: status.StateBadCredentials, Message: "Reconnect WeChat in 1a2o."})
		}
	}()
}
func (c *client) Connect(ctx context.Context) {
	bot := wx.DefaultBot(wx.Normal)
	bot.SyncCheckCallback = nil
	bot.UUIDCallback = nil
	store := &sessionStore{bytes.NewReader(bytes.Clone(c.login.Metadata.(*credentials).Session)), c.login}
	if err := bot.HotLogin(store); err != nil {
		bot.Exit()
		c.login.BridgeState.Send(status.BridgeState{StateEvent: status.StateBadCredentials, Message: "Scan a new WeChat QR code."})
		return
	}
	c.attach(bot)
	c.login.BridgeState.Send(status.BridgeState{StateEvent: status.StateConnected})
}
func (c *client) Disconnect() {
	c.mu.Lock()
	bot := c.bot
	c.bot = nil
	c.mu.Unlock()
	if bot != nil {
		bot.Exit()
	}
}
func (c *client) LogoutRemote(ctx context.Context) {
	c.mu.Lock()
	bot := c.bot
	c.bot = nil
	c.mu.Unlock()
	if bot != nil {
		_ = bot.Logout()
		bot.Exit()
	}
}
func (c *client) owner() (*wx.Self, error) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	if c.bot == nil {
		return nil, errors.New("Reconnect WeChat")
	}
	return c.bot.GetCurrentUser()
}
func (c *client) IsLoggedIn() bool { _, err := c.owner(); return err == nil }
func (c *client) IsThisUser(ctx context.Context, id networkid.UserID) bool {
	u, e := c.owner()
	return e == nil && u.UserName == string(id)
}
func (c *client) person(id string) (*wx.User, error) {
	u, err := c.owner()
	if err != nil {
		return nil, err
	}
	if id == u.UserName {
		return u.User, nil
	}
	for _, v := range u.ContactList() {
		if v.UserName == id {
			return v, nil
		}
	}
	members, err := u.Members()
	if err != nil {
		return nil, err
	}
	for _, v := range members {
		if v.UserName == id {
			return v, nil
		}
		for _, m := range v.MemberList {
			if m.UserName == id {
				return m, nil
			}
		}
	}
	return nil, errors.New("This WeChat contact is unavailable in the current session")
}
func name(u *wx.User) string {
	if u.RemarkName != "" {
		return u.RemarkName
	}
	return u.NickName
}
func (c *client) GetUserInfo(ctx context.Context, g *b.Ghost) (*b.UserInfo, error) {
	u, err := c.person(string(g.ID))
	if err != nil {
		return nil, err
	}
	return &b.UserInfo{Name: ptr.Ptr(name(u))}, nil
}
func (c *client) GetContactList(ctx context.Context) ([]*b.ResolveIdentifierResponse, error) {
	u, e := c.owner()
	if e != nil {
		return nil, e
	}
	friends, e := u.Friends()
	if e != nil {
		return nil, e
	}
	contacts := make([]*b.ResolveIdentifierResponse, 0, len(friends))
	for _, f := range friends {
		contacts = append(contacts, &b.ResolveIdentifierResponse{UserID: networkid.UserID(f.UserName), UserInfo: &b.UserInfo{Name: ptr.Ptr(name(f.User))}})
	}
	return contacts, nil
}
func (c *client) GetChatInfo(ctx context.Context, p *b.Portal) (*b.ChatInfo, error) {
	u, e := c.person(string(p.ID))
	if e != nil {
		return nil, e
	}
	owner, e := c.owner()
	if e != nil {
		return nil, e
	}
	kind := database.RoomTypeDM
	people := []*wx.User{u}
	if u.IsGroup() {
		kind = database.RoomTypeGroupDM
		people = u.MemberList
	}
	members := &b.ChatMemberList{IsFull: len(people) > 0}
	members.Members = append(members.Members, b.ChatMember{EventSender: b.EventSender{IsFromMe: true, Sender: networkid.UserID(owner.UserName)}, Membership: event.MembershipJoin})
	for _, v := range people {
		if v.UserName != owner.UserName {
			members.Members = append(members.Members, b.ChatMember{EventSender: b.EventSender{Sender: networkid.UserID(v.UserName)}, Membership: event.MembershipJoin})
		}
	}
	return &b.ChatInfo{Name: ptr.Ptr(name(u)), Type: &kind, Members: members}, nil
}
func (c *client) GetCapabilities(ctx context.Context, p *b.Portal) *event.RoomFeatures {
	return &event.RoomFeatures{MaxTextLength: 10000}
}
func (c *client) incoming(m *wx.Message) {
	if !(m.IsText() || m.IsPicture() || m.IsVoice() || m.IsVideo() || m.IsMedia()) {
		return
	}
	target := m.FromUserName
	if m.IsSendBySelf() {
		target = m.ToUserName
	}
	sender := m.FromUserName
	if m.IsSendByGroup() {
		if u, e := m.SenderInGroup(); e == nil {
			sender = u.UserName
		}
	}
	c.login.Bridge.QueueRemoteEvent(c.login, &simplevent.Message[*wx.Message]{EventMeta: simplevent.EventMeta{Type: b.RemoteEventMessage, PortalKey: networkid.PortalKey{ID: networkid.PortalID(target), Receiver: c.login.ID}, CreatePortal: true, Sender: b.EventSender{Sender: networkid.UserID(sender), IsFromMe: m.IsSendBySelf()}, Timestamp: time.Unix(m.CreateTime, 0)}, ID: networkid.MessageID(m.MsgId), Data: m, ConvertMessageFunc: convert})
}
func convert(ctx context.Context, p *b.Portal, intent b.MatrixAPI, m *wx.Message) (*b.ConvertedMessage, error) {
	content := &event.MessageEventContent{MsgType: event.MsgText, Body: m.Content}
	if !m.IsText() {
		resp, e := m.GetFile()
		if e != nil {
			return nil, e
		}
		defer resp.Body.Close()
		if resp.StatusCode != 200 {
			return nil, fmt.Errorf("WeChat media returned HTTP %d", resp.StatusCode)
		}
		data, e := io.ReadAll(io.LimitReader(resp.Body, 32<<20+1))
		if e != nil || len(data) > 32<<20 {
			return nil, errors.New("WeChat media could not be loaded")
		}
		mime := resp.Header.Get("Content-Type")
		if mime == "" {
			mime = http.DetectContentType(data)
		}
		fn := m.FileName
		if fn == "" {
			fn = "Attachment"
		}
		content = &event.MessageEventContent{MsgType: event.MsgFile, Body: fn, Info: &event.FileInfo{MimeType: mime, Size: len(data)}}
		if m.IsPicture() {
			content.MsgType = event.MsgImage
		} else if m.IsVoice() {
			content.MsgType = event.MsgAudio
		} else if m.IsVideo() {
			content.MsgType = event.MsgVideo
		}
		content.URL, content.File, e = intent.UploadMedia(ctx, p.MXID, data, fn, mime)
		if e != nil {
			return nil, e
		}
	}
	return &b.ConvertedMessage{Parts: []*b.ConvertedMessagePart{{Type: event.EventMessage, Content: content}}}, nil
}

type recipient interface {
	SendText(string) (*wx.SentMessage, error)
	SendImage(io.Reader) (*wx.SentMessage, error)
	SendVideo(io.Reader) (*wx.SentMessage, error)
	SendFile(io.Reader) (*wx.SentMessage, error)
}

func (c *client) HandleMatrixMessage(ctx context.Context, msg *b.MatrixMessage) (*b.MatrixMessageResponse, error) {
	u, e := c.person(string(msg.Portal.ID))
	if e != nil {
		return nil, e
	}
	var to recipient
	if group, ok := u.AsGroup(); ok {
		to = group
	} else if friend, ok := u.AsFriend(); ok {
		to = friend
	} else {
		return nil, errors.New("Unsupported WeChat recipient")
	}
	var sent *wx.SentMessage
	if msg.Content.MsgType == event.MsgText {
		sent, e = to.SendText(msg.Content.Body)
	} else {
		if !strings.HasPrefix(string(msg.Content.URL), "mxc://") {
			return nil, errors.New("Missing attachment")
		}
		data, err := msg.Portal.Bridge.Bot.DownloadMedia(ctx, msg.Content.URL, msg.Content.File)
		if err != nil {
			return nil, err
		}
		switch msg.Content.MsgType {
		case event.MsgImage:
			sent, e = to.SendImage(bytes.NewReader(data))
		case event.MsgVideo:
			sent, e = to.SendVideo(bytes.NewReader(data))
		default:
			sent, e = to.SendFile(bytes.NewReader(data))
		}
	}
	if e != nil {
		return nil, e
	}
	return &b.MatrixMessageResponse{DB: &database.Message{ID: networkid.MessageID(sent.MsgId), SenderID: networkid.UserID(sent.FromUserName)}}, nil
}
func main() {
	m := mxmain.BridgeMain{Name: "1a2o-wechat", Version: "1.0", Description: "WeChat Web connector for 1a2o", URL: "https://github.com/thencious/1a2o", Connector: &connector{}}
	m.InitVersion("", "", "")
	m.Run()
}

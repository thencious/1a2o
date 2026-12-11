package main

import (
	"context"
	"errors"
	"go.mau.fi/util/configupgrade"
	b "maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/database"
	"maunium.net/go/mautrix/bridgev2/matrix/mxmain"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/bridgev2/status"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type connector struct{}
type credentials struct{ Folder, Account, ACI string }

func (*connector) Init(*b.Bridge)              {}
func (*connector) Start(context.Context) error { return nil }
func (*connector) GetName() b.BridgeName {
	return b.BridgeName{DisplayName: "Signal", NetworkID: "signal", NetworkURL: "https://signal.org", BeeperBridgeType: "1a2o/signal", DefaultPort: 29426}
}
func (*connector) GetDBMetaTypes() database.MetaTypes {
	return database.MetaTypes{UserLogin: func() any { return &credentials{} }}
}
func (*connector) GetCapabilities() *b.NetworkGeneralCapabilities {
	return &b.NetworkGeneralCapabilities{}
}
func (*connector) GetBridgeInfoVersion() (int, int)                 { return 1, 1 }
func (*connector) GetConfig() (string, any, configupgrade.Upgrader) { return "", nil, nil }
func (*connector) GetLoginFlows() []b.LoginFlow {
	return []b.LoginFlow{{ID: "qr", Name: "Link with Signal", Description: "Scan with Signal on your phone."}}
}
func (*connector) CreateLogin(_ context.Context, u *b.User, id string) (b.LoginProcess, error) {
	if id != "qr" {
		return nil, errors.New("Unknown sign-in method")
	}
	return &pairing{owner: u}, nil
}
func (*connector) LoadUserLogin(_ context.Context, l *b.UserLogin) error {
	l.Client = &client{login: l}
	return nil
}

type pairing struct {
	owner       *b.User
	mu          sync.Mutex
	device      *device
	folder, uri string
}

func (p *pairing) Start(ctx context.Context) (*b.LoginStep, error) {
	folder, e := os.MkdirTemp(".", "device-")
	if e != nil {
		return nil, e
	}
	d, e := openDevice(folder)
	if e != nil {
		return nil, e
	}
	p.mu.Lock()
	p.device = d
	p.folder = folder
	p.mu.Unlock()
	var res struct{ DeviceLinkURI string }
	if e = d.call(ctx, "startLink", nil, &res); e != nil {
		p.Cancel()
		return nil, e
	}
	if !strings.HasPrefix(res.DeviceLinkURI, "sgnl://linkdevice?") {
		p.Cancel()
		return nil, errors.New("Signal could not generate a linking code")
	}
	p.uri = res.DeviceLinkURI
	return &b.LoginStep{Type: b.LoginStepTypeDisplayAndWait, StepID: "1a2o.signal.qr", Instructions: "In Signal on your phone, open Settings → Linked devices and scan this code.", DisplayAndWaitParams: &b.LoginDisplayAndWaitParams{Type: b.LoginDisplayTypeQR, Data: p.uri}}, nil
}
func (p *pairing) Cancel() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.device != nil {
		p.device.stop()
		p.device = nil
	}
}
func (p *pairing) Wait(ctx context.Context) (*b.LoginStep, error) {
	p.mu.Lock()
	d := p.device
	p.mu.Unlock()
	if d == nil {
		return nil, context.Canceled
	}
	var res struct{ Number, ACI string }
	if err := d.call(ctx, "finishLink", map[string]any{"deviceLinkUri": p.uri, "deviceName": "1a2o"}, &res); err != nil {
		p.Cancel()
		return nil, err
	}
	account := res.Number
	if account == "" {
		account = res.ACI
	}
	if account == "" || res.ACI == "" {
		p.Cancel()
		return nil, errors.New("Signal did not confirm the linked device")
	}
	p.mu.Lock()
	if p.device != d {
		p.mu.Unlock()
		return nil, context.Canceled
	}
	p.device = nil
	p.mu.Unlock()
	ul, err := p.owner.NewLogin(ctx, &database.UserLogin{ID: networkid.UserLoginID(res.ACI), RemoteName: account, RemoteProfile: status.RemoteProfile{Phone: res.Number}, Metadata: &credentials{filepath.Base(p.folder), account, res.ACI}}, &b.NewLoginParams{LoadUserLogin: func(_ context.Context, l *b.UserLogin) error {
		c := &client{login: l}
		l.Client = c
		c.attach(d)
		return nil
	}})
	if err != nil {
		d.stop()
		return nil, err
	}
	return &b.LoginStep{Type: b.LoginStepTypeComplete, StepID: "1a2o.signal.linked", CompleteParams: &b.LoginCompleteParams{UserLogin: ul, UserLoginID: ul.ID}}, nil
}

type client struct {
	login *b.UserLogin
	mu    sync.Mutex
	d     *device
}

func (c *client) meta() *credentials { return c.login.Metadata.(*credentials) }
func (c *client) IsLoggedIn() bool   { c.mu.Lock(); defer c.mu.Unlock(); return c.d != nil }
func (c *client) IsThisUser(_ context.Context, id networkid.UserID) bool {
	return string(id) == c.meta().ACI || string(id) == c.meta().Account
}
func (c *client) Connect(ctx context.Context) {
	folder := c.meta().Folder
	if folder != filepath.Base(folder) || !strings.HasPrefix(folder, "device-") {
		return
	}
	d, e := openDevice(folder)
	if e != nil {
		c.login.BridgeState.Send(status.BridgeState{StateEvent: status.StateUnknownError, Message: "Could not open the linked Signal device."})
		return
	}
	c.attach(d)
}
func (c *client) attach(d *device) {
	c.mu.Lock()
	old := c.d
	c.d = d
	c.mu.Unlock()
	old.stop()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		err := d.call(ctx, "subscribeReceive", map[string]any{"account": c.meta().Account}, nil)
		cancel()
		if err == nil {
			c.login.BridgeState.Send(status.BridgeState{StateEvent: status.StateConnected})
			for raw := range d.received {
				c.incoming(raw)
			}
		} else {
			d.stop()
		}
		c.mu.Lock()
		active := c.d == d
		if active {
			c.d = nil
		}
		c.mu.Unlock()
		if active {
			c.login.BridgeState.Send(status.BridgeState{StateEvent: status.StateBadCredentials, Message: "Reconnect Signal under Messages settings."})
		}
	}()
}
func (c *client) Disconnect() { c.mu.Lock(); d := c.d; c.d = nil; c.mu.Unlock(); d.stop() }
func (c *client) LogoutRemote(ctx context.Context) {
	// Remove only this local linked-device store. The phone controls the linked-device list.
	_ = c.call(ctx, "deleteLocalAccountData", map[string]any{"ignoreRegistered": true}, nil)
	c.Disconnect()
}
func (c *client) call(ctx context.Context, method string, args map[string]any, out any) error {
	c.mu.Lock()
	d := c.d
	c.mu.Unlock()
	if d == nil {
		return errors.New("Reconnect Signal in Messages settings")
	}
	args["account"] = c.meta().Account
	return d.call(ctx, method, args, out)
}
func main() {
	m := mxmain.BridgeMain{Name: "1a2o-signal", Version: "1.0", Description: "Linked Signal device for 1a2o", URL: "https://github.com/thencious/1a2o", Connector: &connector{}}
	m.InitVersion("", "", "")
	m.Run()
}

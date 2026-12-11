package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"os/exec"
	"sync"
	"sync/atomic"
)

type packet struct {
	ID     int64
	Method string
	Params json.RawMessage
	Result json.RawMessage
	Error  *struct{ Code int }
}

// A single linked device uses a private pipe. There is no listening RPC socket.
type device struct {
	process  *exec.Cmd
	input    io.WriteCloser
	write    sync.Mutex
	serial   atomic.Int64
	pending  sync.Map
	closed   chan struct{}
	ending   chan struct{}
	once     sync.Once
	received chan json.RawMessage
}

func openDevice(folder string) (*device, error) {
	java, library := os.Getenv("ONE_A_TWO_O_SIGNAL_JAVA"), os.Getenv("ONE_A_TWO_O_SIGNAL_LIBRARY")
	if java == "" || library == "" {
		return nil, errors.New("Signal runtime is unavailable")
	}
	cmd := exec.Command(java, "--enable-native-access=ALL-UNNAMED", "-cp", library, "org.asamk.signal.Main", "--config", folder, "jsonRpc", "--receive-mode", "manual")
	input, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	output, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	d := &device{process: cmd, input: input, closed: make(chan struct{}), ending: make(chan struct{}), received: make(chan json.RawMessage, 128)}
	if err = cmd.Start(); err != nil {
		return nil, err
	}
	go func() {
		scan := bufio.NewScanner(output)
		scan.Buffer(make([]byte, 65536), 96<<20)
		for scan.Scan() {
			var v packet
			if json.Unmarshal(scan.Bytes(), &v) != nil {
				continue
			}
			if v.Method == "receive" {
				select {
				case d.received <- v.Params:
				case <-d.ending:
				}
				continue
			}
			if waiter, ok := d.pending.Load(v.ID); ok {
				waiter.(chan packet) <- v
			}
		}
		_ = cmd.Wait()
		close(d.closed)
		close(d.received)
	}()
	return d, nil
}
func (d *device) call(ctx context.Context, method string, params map[string]any, out any) error {
	id := d.serial.Add(1)
	ch := make(chan packet, 1)
	d.pending.Store(id, ch)
	defer d.pending.Delete(id)
	d.write.Lock()
	err := json.NewEncoder(d.input).Encode(map[string]any{"jsonrpc": "2.0", "id": id, "method": method, "params": params})
	d.write.Unlock()
	if err != nil {
		return errors.New("The Signal service stopped")
	}
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-d.closed:
		return errors.New("Signal disconnected")
	case reply := <-ch:
		if reply.Error != nil {
			return errors.New("Signal declined " + method + ". Check your linked devices and connection.")
		}
		if out != nil {
			return json.Unmarshal(reply.Result, out)
		}
		return nil
	}
}
func (d *device) stop() {
	if d != nil {
		d.once.Do(func() { close(d.ending); _ = d.input.Close(); _ = d.process.Process.Kill() })
	}
}

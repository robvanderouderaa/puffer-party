/* Serverless multiplayer: WebRTC data channels via PeerJS (uses PeerJS's free public signalling broker only to exchange the handshake;
   game data flows peer-to-peer; the host's browser is the game server). */
(function (root) {
  'use strict';
  const PREFIX = 'krillpuffer-';
  const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const makeCode = () => Array.from({ length: 4 }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join('');
  const clean = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/[01OI]/g, '');

  function need() { if (!root.Peer) throw new Error('PeerJS failed to load (offline?)'); }

  // h: {onOpen(code), onJoin(connId), onMsg(connId,msg), onLeave(connId), onError(err)}
  function host(h) {
    need();
    let tries = 0, peer, code, conns = {};
    const open = () => {
      code = makeCode();
      peer = new root.Peer(PREFIX + code, { debug: 0 });
      peer.on('open', () => h.onOpen(code));
      peer.on('error', (e) => {
        if (e.type === 'unavailable-id' && tries++ < 8) { try { peer.destroy(); } catch (_) {} return open(); }
        h.onError && h.onError(e);
      });
      peer.on('connection', (conn) => {
        conn.on('open', () => { conns[conn.peer] = conn; h.onJoin(conn.peer); });
        conn.on('data', (m) => h.onMsg(conn.peer, m));
        const gone = () => { if (conns[conn.peer] === conn) { delete conns[conn.peer]; h.onLeave(conn.peer); } };
        conn.on('close', gone); conn.on('error', gone);
      });
      peer.on('disconnected', () => { try { peer.reconnect(); } catch (_) {} });
    };
    open();
    return {
      get code() { return code; },
      sendTo(id, m) { const c = conns[id]; if (c && c.open) c.send(m); },
      broadcast(m) { Object.values(conns).forEach(c => c.open && c.send(m)); },
      drop(id) { const c = conns[id]; if (c) { delete conns[id]; try { c.close(); } catch (_) {} } },
      close() { try { peer.destroy(); } catch (_) {} }
    };
  }

  // h: {onOpen(), onMsg(msg), onClose(), onError(err)}
  function join(codeIn, h) {
    need();
    const code = clean(codeIn);
    const peer = new root.Peer({ debug: 0 });
    let conn, opened = false;
    peer.on('error', (e) => h.onError && h.onError(e));
    peer.on('open', () => {
      conn = peer.connect(PREFIX + code, { reliable: true });
      conn.on('open', () => { opened = true; h.onOpen(); });
      conn.on('data', h.onMsg);
      conn.on('close', () => h.onClose && h.onClose());
      conn.on('error', (e) => h.onError && h.onError(e));
    });
    setTimeout(() => { if (!opened) h.onError && h.onError({ type: 'timeout' }); }, 15000);
    return { send(m) { if (conn && conn.open) conn.send(m); }, close() { try { peer.destroy(); } catch (_) {} } };
  }

  root.PPNet = { host, join, clean };
})(window);

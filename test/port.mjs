// A free port from the operating system, for tests that start a real server. Picking one at random can land on a
// port fetch() refuses to call (4045 and 3659 are two) or on one another test file is already using.
import net from 'node:net';
export const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

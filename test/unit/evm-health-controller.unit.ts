import { ConsoleLogger, LogLevel } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { expect } from 'chai';
import * as http from 'http';
import { AddressInfo } from 'net';
import { IConfig } from '../../src/config/interfaces/common';
import { EVMHealthController } from '../../src/controllers/evm-health.controller';
import { EvmNodeEngineService } from '../../src/services/evm-services/evm-node-engine.service';
import { redactUrls } from '../../src/utils/redact';

const SECRET = 'supersecretapikey';

/** ConsoleLogger that collects formatted lines instead of writing to stdout. */
class CapturingLogger extends ConsoleLogger {
  lines: string[] = [];
  protected override printMessages(
    messages: unknown[],
    _context: string,
    logLevel: LogLevel,
  ): void {
    for (const m of messages) {
      this.lines.push(this.stringifyMessage(m, logLevel));
    }
  }
}

/** RPC node that answers the chain id and fails every other call with 503. */
function failingNode(): http.Server {
  return http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const payload = JSON.parse(body) as { id: number; method: string };
      if (!Array.isArray(payload) && payload.method === 'eth_chainId') {
        res.setHeader('content-type', 'application/json');
        res.end(
          JSON.stringify({ jsonrpc: '2.0', id: payload.id, result: '0xe' }),
        );
      } else {
        res.writeHead(503);
        res.end('down');
      }
    });
  });
}

describe('redactUrls', () => {
  it('keeps scheme and host, drops path, query and credentials', () => {
    expect(
      redactUrls(
        `failed (request={"url":"https://user:pw@rpc.example.com:8545/v1/${SECRET}?key=${SECRET}"}) and ws://n.example.org/${SECRET}`,
      ),
    ).to.equal(
      'failed (request={"url":"https://rpc.example.com:8545/…"}) and ws://n.example.org/…',
    );
  });

  it('handles bracketed IPv6 hosts', () => {
    expect(
      redactUrls(
        `failed (request={"url":"http://[::1]:8545/v2/${SECRET}"}) via http://[2001:db8::1]/${SECRET}?k=${SECRET}`,
      ),
    ).to.equal(
      'failed (request={"url":"http://[::1]:8545/…"}) via http://[2001:db8::1]/…',
    );
  });

  it('adds no ellipsis when nothing was dropped', () => {
    expect(
      redactUrls(
        'at http://0.0.0.0:3100 and http://[::1]:8545/ via https://u:p@h.example',
      ),
    ).to.equal(
      'at http://0.0.0.0:3100 and http://[::1]:8545 via https://h.example/…',
    );
  });

  it('leaves text without URLs alone', () => {
    expect(redactUrls('connect ECONNREFUSED 10.0.0.5:8545')).to.equal(
      'connect ECONNREFUSED 10.0.0.5:8545',
    );
  });

  it('redacts a URL at the end of a coloured line and keeps the colour reset', () => {
    expect(
      redactUrls(
        '\x1b[32mServer started listening at http://0.0.0.0:3100\x1b[39m',
      ),
    ).to.equal(
      '\x1b[32mServer started listening at http://0.0.0.0:3100\x1b[39m',
    );
  });

  it('falls back to <url> for a URL that does not parse', () => {
    expect(redactUrls(`dial http://ex%zz/rpc?key=${SECRET}`)).to.equal(
      'dial <url>',
    );
  });
});

describe('EVM health controller on node failure', () => {
  let node: http.Server;
  let rpcUrl: string;

  before(async () => {
    node = failingNode();
    await new Promise<void>((resolve) => node.listen(0, '127.0.0.1', resolve));
    const { port } = node.address() as AddressInfo;
    rpcUrl = `http://127.0.0.1:${port}/v1/${SECRET}`;
  });

  after(() => node.close());

  for (const route of ['nodeState', 'nodeVersion'] as const) {
    it(`${route} answers a generic error and logs the detail without the key`, async () => {
      const engine = new EvmNodeEngineService({
        getOrThrow: () => rpcUrl,
      } as unknown as ConfigService<IConfig>);
      const logger = new CapturingLogger();
      const controller = new EVMHealthController(engine);
      Object.assign(controller, { logger });
      try {
        const res = await controller[route]();

        expect(res.status).to.equal('ERROR');
        expect(res.errorMessage).to.equal('EVM node unavailable');
        expect(JSON.stringify(res)).to.not.include(SECRET);

        const error = logger.lines.find((l) => l.includes('failed'));
        expect(error).to.include('503');
        expect(error).to.include('127.0.0.1');
        expect(error).to.not.include(SECRET);
      } finally {
        engine.provider.destroy();
      }
    });
  }
});

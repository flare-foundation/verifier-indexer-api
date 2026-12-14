import { IXrpGetTransactionRes, XrpTransaction } from '@flarenetwork/mcc';

// Temporary, see `GatedXrpTransaction`.
const XRP_PENDING_FIXES_ACTIVATION = {
  mainnet: 1797940800, // start of Flare voting round 1550120 (2026-12-22 12:00 UTC)
  testnet: 1797336000, // start of Coston2 voting round 1543400 (2026-12-15 12:00 UTC)
};

let activation: number | undefined;

/**
 * Activation time of `GatedXrpTransaction` in unix seconds. XRP_PENDING_FIXES_ACTIVATION overrides it.
 * Read once and kept for the life of the process.
 */
export function xrpPendingFixesActivation(): number {
  if (activation === undefined) {
    const raw = process.env.XRP_PENDING_FIXES_ACTIVATION;
    if (raw === undefined || raw === '') {
      activation =
        process.env.TESTNET == 'true'
          ? XRP_PENDING_FIXES_ACTIVATION.testnet
          : XRP_PENDING_FIXES_ACTIVATION.mainnet;
    } else if (/^\d{9,10}$/.test(raw)) {
      activation = Number(raw);
    } else {
      throw new Error(
        `XRP_PENDING_FIXES_ACTIVATION must be unix seconds, got '${raw}'`,
      );
    }
  }
  return activation;
}

/**
 * XRP transaction with mcc's pending fixes for transactions from the activation time.
 * `timestamp` is the indexed ledger time (`TransactionResult.timestamp`).
 * Temporary: remove 14 days after the activation time at the earliest, when no transaction from
 * before it can be attested any more (fdc-client lowest used timestamp limit).
 */
export class GatedXrpTransaction extends XrpTransaction {
  constructor(data: IXrpGetTransactionRes, timestamp: number) {
    super(data, {
      applyPendingFixes: timestamp >= xrpPendingFixesActivation(),
    });
  }
}

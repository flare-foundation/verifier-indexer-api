import { standardAddressHash } from '@flarenetwork/mcc';
import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';
import { DBXrpTransaction } from '../../src/entity/xrp-entity-definitions';
import { TransactionResult } from '../../src/indexed-query-manager/indexed-query-manager-types';
import { responseBalanceDecreasingTransaction } from '../../src/verification/balance-decreasing-transaction/balance-decreasing-transaction';
import { responsePayment } from '../../src/verification/payment/payment';
import { responseReferencedPaymentNonExistence } from '../../src/verification/referenced-payment-nonexistence/referenced-payment-nonexistence';
import { AttestationResponseStatus } from '../../src/verification/response-status';
import { responseXRPPayment } from '../../src/verification/xrp-payment/xrp-payment';
import { responseXRPPaymentNonexistence } from '../../src/verification/xrp-payment-nonexistence/xrp-payment-nonexistence';
import { GatedXrpTransaction } from '../../src/verification/xrp-transaction';

// Testnet delegated payments in the shape `DBXrpTransaction.responseJson` returns.
const OWNER = 'rJQcb11oaWYRAwRf2r8G734RmMoFjgVRei';
const DELEGATE = 'r3yN9RxhEh9NPGDq5xJpHgBq75MNX5Gu8f';
const DESTINATION = 'rw2qtPAuGb7TQDttMsRfCroK2fnosLPwec';
const MEMO = 'aa'.repeat(32);
const ZERO = '0x' + '0'.repeat(64);

const ACTIVATION = 1_800_000_000;
const BEFORE = ACTIVATION - 1;
const AFTER = ACTIVATION;

type Json = { result: Record<string, unknown> };

function fixture(name: string): Json {
  const file = path.join(
    __dirname,
    'fixtures',
    'xrp-transaction-rules',
    `${name}.json`,
  );
  const json = JSON.parse(fs.readFileSync(file, 'utf8')) as Json;
  json.result.Memos = [{ Memo: { MemoData: MEMO } }];
  return json;
}

// Builds the row the way the indexer stores it and reads it back through `DBXrpTransaction`.
function dbTransaction(json: Json, timestamp: number): TransactionResult {
  const { meta, ...tx } = json.result;
  const row = new DBXrpTransaction();
  row.hash = tx.hash as string;
  row.block_number = 100;
  row.timestamp = timestamp;
  row.response = JSON.stringify({ ...tx, metaData: meta });
  return row.toTransactionResult();
}

const header = {
  attestationType: '0x' + '0'.repeat(64),
  sourceId: '0x' + '0'.repeat(64),
  messageIntegrityCode: '0x',
};
const range = {
  minimalBlockNumber: '1',
  deadlineBlockNumber: '200',
  deadlineTimestamp: String(2_000_000_000),
};
const block = (blockNumber: number) => ({
  blockNumber,
  timestamp: 1_000_000_000 + blockNumber,
  transactions: 0,
  confirmed: true,
  blockHash: '',
});

function xrpPayment(json: Json, timestamp: number) {
  const requestBody = {
    transactionId: '0x' + (json.result.hash as string),
    proofOwner: '0x' + '0'.repeat(40),
  };
  return responseXRPPayment(dbTransaction(json, timestamp), {
    ...header,
    requestBody,
  } as never);
}

function payment(json: Json, timestamp: number) {
  const requestBody = {
    transactionId: '0x' + (json.result.hash as string),
    inUtxo: '0',
    utxo: '0',
  };
  return responsePayment(dbTransaction(json, timestamp), GatedXrpTransaction, {
    ...header,
    requestBody,
  } as never);
}

function balanceDecreasing(json: Json, timestamp: number) {
  const requestBody = {
    transactionId: '0x' + (json.result.hash as string),
    sourceAddressIndicator: standardAddressHash(OWNER),
  };
  return responseBalanceDecreasingTransaction(
    dbTransaction(json, timestamp),
    GatedXrpTransaction,
    { ...header, requestBody } as never,
    0,
  );
}

function referencedPaymentNonexistence(json: Json, timestamp: number) {
  const requestBody = {
    ...range,
    destinationAddressHash: standardAddressHash(DESTINATION),
    amount: '1000000',
    standardPaymentReference: '0x' + MEMO,
    checkSourceAddresses: false,
    sourceAddressesRoot: ZERO,
  };
  return responseReferencedPaymentNonExistence(
    [dbTransaction(json, timestamp)],
    GatedXrpTransaction,
    block(201),
    block(1),
    { ...header, requestBody } as never,
  );
}

function xrpPaymentNonexistence(json: Json, timestamp: number) {
  const requestBody = {
    ...range,
    destinationAddressHash: standardAddressHash(DELEGATE),
    amount: '1',
    checkFirstMemoData: false,
    firstMemoDataHash: ZERO,
    checkDestinationTag: false,
    destinationTag: '0',
    proofOwner: '0x' + '0'.repeat(40),
  };
  return responseXRPPaymentNonexistence(
    [dbTransaction(json, timestamp)],
    block(201),
    block(1),
    { ...header, requestBody } as never,
  );
}

describe('XRP pending fixes activation', () => {
  before(() => {
    process.env.XRP_PENDING_FIXES_ACTIVATION = String(ACTIVATION);
  });
  after(() => {
    delete process.env.XRP_PENDING_FIXES_ACTIVATION;
  });

  const delegated = fixture('delegated');
  const delegateIsDestination = fixture('delegate-is-destination');

  it('XRPPayment', () => {
    expect(xrpPayment(delegated, BEFORE).status).to.equal(
      AttestationResponseStatus.UNEXPECTED_NUMBER_OF_PARTICIPANTS,
    );
    expect(xrpPayment(delegated, AFTER).status).to.equal(
      AttestationResponseStatus.NO_NATIVE_PAYMENT,
    );
  });

  it('Payment', () => {
    expect(payment(delegated, BEFORE).status).to.equal(
      AttestationResponseStatus.UNEXPECTED_NUMBER_OF_PARTICIPANTS,
    );
    expect(payment(delegated, AFTER).status).to.equal(
      AttestationResponseStatus.NO_NATIVE_PAYMENT,
    );
  });

  it('BalanceDecreasingTransaction', () => {
    expect(
      balanceDecreasing(delegated, BEFORE).response.responseBody
        .standardPaymentReference,
    ).to.equal('0x' + MEMO);
    expect(
      balanceDecreasing(delegated, AFTER).response.responseBody
        .standardPaymentReference,
    ).to.equal(ZERO);
  });

  it('ReferencedPaymentNonexistence', () => {
    expect(referencedPaymentNonexistence(delegated, BEFORE).status).to.equal(
      AttestationResponseStatus.REFERENCED_TRANSACTION_EXISTS,
    );
    expect(referencedPaymentNonexistence(delegated, AFTER).status).to.equal(
      AttestationResponseStatus.VALID,
    );
  });

  it('XRPPaymentNonexistence', () => {
    expect(
      xrpPaymentNonexistence(delegateIsDestination, BEFORE).status,
    ).to.equal(AttestationResponseStatus.REFERENCED_TRANSACTION_EXISTS);
    expect(
      xrpPaymentNonexistence(delegateIsDestination, AFTER).status,
    ).to.equal(AttestationResponseStatus.VALID);
  });
});

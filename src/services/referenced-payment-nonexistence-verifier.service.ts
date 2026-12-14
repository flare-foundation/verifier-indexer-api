import {
  BtcTransaction,
  DogeTransaction,
  TransactionBase,
} from '@flarenetwork/mcc';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EntityManager } from 'typeorm';
import { VerifierType } from '../config/configuration';
import {
  AttestationResponseDTO_ReferencedPaymentNonexistence_Response,
  ReferencedPaymentNonexistence_Request,
  ReferencedPaymentNonexistence_Response,
} from '../dtos/attestation-types/ReferencedPaymentNonexistence.dto';
import { serializeBigInts } from '../external-libs/serializeBigInts';
import { verifyReferencedPaymentNonExistence } from '../verification/referenced-payment-nonexistence/referenced-payment-nonexistence';
import { BaseVerifierServiceWithIndexer } from './common/verifier-base.service';
import { IConfig } from 'src/config/interfaces/common';
import { GatedXrpTransaction } from '../verification/xrp-transaction';

abstract class BaseReferencedPaymentNonexistenceVerifierService extends BaseVerifierServiceWithIndexer<
  ReferencedPaymentNonexistence_Request,
  ReferencedPaymentNonexistence_Response
> {
  protected constructor(
    protected configService: ConfigService<IConfig>,
    protected manager: EntityManager,
    verifierType: VerifierType,
  ) {
    super(
      configService,
      manager,
      'ReferencedPaymentNonexistence',
      verifierType,
    );
  }

  async _verifyRequest<T extends TransactionBase<unknown>>(
    TransactionClass: new (...args: unknown[]) => T,
    fixedRequest: ReferencedPaymentNonexistence_Request,
  ): Promise<AttestationResponseDTO_ReferencedPaymentNonexistence_Response> {
    const result = await verifyReferencedPaymentNonExistence(
      TransactionClass,
      fixedRequest,
      this.indexedQueryManager,
    );
    return serializeBigInts({
      status: result.status,
      response: result.response,
    });
  }
}

@Injectable()
export class DOGEReferencedPaymentNonexistenceVerifierService extends BaseReferencedPaymentNonexistenceVerifierService {
  constructor(
    protected configService: ConfigService<IConfig>,
    protected manager: EntityManager,
  ) {
    super(configService, manager, VerifierType.DOGE);
  }

  async verifyRequest(
    fixedRequest: ReferencedPaymentNonexistence_Request,
  ): Promise<AttestationResponseDTO_ReferencedPaymentNonexistence_Response> {
    return this._verifyRequest(DogeTransaction, fixedRequest);
  }
}

@Injectable()
export class BTCReferencedPaymentNonexistenceVerifierService extends BaseReferencedPaymentNonexistenceVerifierService {
  constructor(
    protected configService: ConfigService<IConfig>,
    protected manager: EntityManager,
  ) {
    super(configService, manager, VerifierType.BTC);
  }

  async verifyRequest(
    fixedRequest: ReferencedPaymentNonexistence_Request,
  ): Promise<AttestationResponseDTO_ReferencedPaymentNonexistence_Response> {
    return this._verifyRequest(BtcTransaction, fixedRequest);
  }
}

@Injectable()
export class XRPReferencedPaymentNonexistenceVerifierService extends BaseReferencedPaymentNonexistenceVerifierService {
  constructor(
    protected configService: ConfigService<IConfig>,
    protected manager: EntityManager,
  ) {
    super(configService, manager, VerifierType.XRP);
  }

  async verifyRequest(
    fixedRequest: ReferencedPaymentNonexistence_Request,
  ): Promise<AttestationResponseDTO_ReferencedPaymentNonexistence_Response> {
    return this._verifyRequest(GatedXrpTransaction, fixedRequest);
  }
}

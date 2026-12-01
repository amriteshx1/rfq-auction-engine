import 'dotenv/config';
import dns from 'node:dns';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}

const origLookup = dns.lookup;
const resolver = new dns.Resolver();
resolver.setServers(['8.8.8.8', '1.1.1.1']);
dns.lookup = (hostname, options, callback) => {
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }
  origLookup(hostname, options, (err, address, family) => {
    if (!err) return callback(null, address, family);
    resolver.resolve4(hostname, (rErr, addresses) => {
      if (rErr || !addresses?.length) return callback(err);
      if (options?.all) return callback(null, addresses.map((a) => ({ address: a, family: 4 })));
      return callback(null, addresses[0], 4);
    });
  });
};

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

const now = Date.now();
const mins = (m) => new Date(now + m * 60_000);
const hours = (h) => new Date(now + h * 3_600_000);
const daysAgo = (d) => new Date(now - d * 86_400_000);
const dateOnly = (iso) => new Date(`${iso}T00:00:00.000Z`);
const normalize = (name) => name.trim().replace(/\s+/g, ' ').toLowerCase();

async function seedRfq(spec) {
  const existing = await prisma.rfq.findUnique({ where: { referenceId: spec.referenceId } });
  if (existing) {
    console.log(`Skipping ${spec.referenceId} (already exists)`);
    return;
  }

  await prisma.$transaction(async (tx) => {
    const rfq = await tx.rfq.create({
      data: {
        referenceId: spec.referenceId,
        name: spec.name,
        bidStartAt: spec.bidStartAt,
        originalCloseAt: spec.originalCloseAt,
        currentCloseAt: spec.currentCloseAt,
        forcedCloseAt: spec.forcedCloseAt,
        serviceDate: dateOnly(spec.serviceDate),
        triggerWindowMinutes: spec.triggerWindowMinutes,
        extensionMinutes: spec.extensionMinutes,
        triggerType: spec.triggerType,
      },
    });

    const supplierMap = new Map();
    for (const item of spec.bids) {
      const norm = normalize(item.carrierName);
      let supplier = supplierMap.get(norm);
      if (!supplier) {
        supplier = await tx.supplier.create({
          data: { rfqId: rfq.id, carrierName: item.carrierName, normalizedName: norm },
        });
        supplierMap.set(norm, supplier);
      }

      const total = (
        Number(item.freight) +
        Number(item.origin) +
        Number(item.destination)
      ).toFixed(2);

      const bid = await tx.bid.create({
        data: {
          rfqId: rfq.id,
          supplierId: supplier.id,
          freightCharges: item.freight,
          originCharges: item.origin,
          destinationCharges: item.destination,
          totalPrice: total,
          transitTimeDays: item.transitTimeDays,
          validUntil: dateOnly(item.validUntil),
          submittedAt: item.submittedAt,
        },
      });

      await tx.activityLog.create({
        data: {
          rfqId: rfq.id,
          bidId: bid.id,
          eventType: 'BID_SUBMITTED',
          occurredAt: item.submittedAt,
          reason: `${item.carrierName} submitted a quote of ${total}`,
        },
      });

      if (item.extension) {
        await tx.activityLog.create({
          data: {
            rfqId: rfq.id,
            bidId: bid.id,
            eventType: 'TIME_EXTENDED',
            occurredAt: item.submittedAt,
            reason: item.extension.reason,
            previousCloseAt: item.extension.previousCloseAt,
            newCloseAt: item.extension.newCloseAt,
          },
        });
      }
    }
    console.log(`Seeded ${spec.referenceId} (${spec.name})`);
  });
}

const auctions = [
  {
    referenceId: 'RFQ-2026-101',
    name: 'Nhava Sheva to Jebel Ali · FCL 40ft',
    bidStartAt: hours(-3),
    originalCloseAt: hours(8),
    currentCloseAt: hours(8.25),
    forcedCloseAt: hours(12),
    serviceDate: '2027-01-15',
    triggerWindowMinutes: 15,
    extensionMinutes: 15,
    triggerType: 'BID_RECEIVED',
    bids: [
      {
        carrierName: 'Maersk Line',
        freight: '1450.00',
        origin: '180.00',
        destination: '220.00',
        transitTimeDays: 6,
        validUntil: '2027-02-01',
        submittedAt: hours(-2),
      },
      {
        carrierName: 'MSC Cargo',
        freight: '1380.00',
        origin: '175.00',
        destination: '215.00',
        transitTimeDays: 7,
        validUntil: '2027-02-01',
        submittedAt: hours(-1.5),
      },
      {
        carrierName: 'Maersk Line',
        freight: '1310.00',
        origin: '170.00',
        destination: '210.00',
        transitTimeDays: 6,
        validUntil: '2027-02-01',
        submittedAt: mins(-25),
        extension: {
          reason: 'Bid received in the trigger window',
          previousCloseAt: hours(8),
          newCloseAt: hours(8.25),
        },
      },
    ],
  },
  {
    referenceId: 'RFQ-2026-102',
    name: 'Chennai to Singapore · Air Express',
    bidStartAt: hours(-4),
    originalCloseAt: hours(14),
    currentCloseAt: hours(14),
    forcedCloseAt: hours(18),
    serviceDate: '2027-01-20',
    triggerWindowMinutes: 10,
    extensionMinutes: 5,
    triggerType: 'L1_CHANGE',
    bids: [
      {
        carrierName: 'DHL Global Forwarding',
        freight: '2100.00',
        origin: '250.00',
        destination: '190.00',
        transitTimeDays: 2,
        validUntil: '2027-01-31',
        submittedAt: hours(-3),
      },
      {
        carrierName: 'FedEx Trade Networks',
        freight: '1980.00',
        origin: '240.00',
        destination: '185.00',
        transitTimeDays: 2,
        validUntil: '2027-01-31',
        submittedAt: hours(-1),
      },
    ],
  },
  {
    referenceId: 'RFQ-2026-103',
    name: 'Mundra to Rotterdam · Reefer Container',
    bidStartAt: hours(-1),
    originalCloseAt: hours(24),
    currentCloseAt: hours(24),
    forcedCloseAt: hours(30),
    serviceDate: '2027-02-05',
    triggerWindowMinutes: 10,
    extensionMinutes: 5,
    triggerType: 'ANY_RANK_CHANGE',
    bids: [
      {
        carrierName: 'CMA CGM',
        freight: '2650.00',
        origin: '320.00',
        destination: '290.00',
        transitTimeDays: 18,
        validUntil: '2027-02-20',
        submittedAt: mins(-30),
      },
    ],
  },
  {
    referenceId: 'RFQ-2026-104',
    name: 'Delhi NCR to Frankfurt · Air Freight',
    bidStartAt: daysAgo(2),
    originalCloseAt: hours(-4),
    currentCloseAt: hours(-4),
    forcedCloseAt: hours(-2),
    serviceDate: '2027-01-10',
    triggerWindowMinutes: 10,
    extensionMinutes: 5,
    triggerType: 'L1_CHANGE',
    bids: [
      {
        carrierName: 'Kuehne+Nagel',
        freight: '3100.00',
        origin: '280.00',
        destination: '240.00',
        transitTimeDays: 3,
        validUntil: '2027-01-25',
        submittedAt: hours(-12),
      },
      {
        carrierName: 'DB Schenker',
        freight: '2950.00',
        origin: '275.00',
        destination: '235.00',
        transitTimeDays: 3,
        validUntil: '2027-01-25',
        submittedAt: hours(-10),
      },
      {
        carrierName: 'Expeditors',
        freight: '3020.00',
        origin: '260.00',
        destination: '230.00',
        transitTimeDays: 4,
        validUntil: '2027-01-25',
        submittedAt: hours(-8),
      },
      {
        carrierName: 'Kuehne+Nagel',
        freight: '2840.00',
        origin: '265.00',
        destination: '225.00',
        transitTimeDays: 3,
        validUntil: '2027-01-25',
        submittedAt: hours(-6),
      },
    ],
  },
  {
    referenceId: 'RFQ-2026-105',
    name: 'Mumbai to Los Angeles · LCL Consolidation',
    bidStartAt: daysAgo(1),
    originalCloseAt: hours(-3),
    currentCloseAt: hours(-2),
    forcedCloseAt: hours(-2),
    serviceDate: '2027-01-28',
    triggerWindowMinutes: 20,
    extensionMinutes: 30,
    triggerType: 'ANY_RANK_CHANGE',
    bids: [
      {
        carrierName: 'Hapag-Lloyd',
        freight: '1750.00',
        origin: '195.00',
        destination: '260.00',
        transitTimeDays: 22,
        validUntil: '2027-02-15',
        submittedAt: hours(-5),
      },
      {
        carrierName: 'ONE Line',
        freight: '1690.00',
        origin: '190.00',
        destination: '255.00',
        transitTimeDays: 21,
        validUntil: '2027-02-15',
        submittedAt: hours(-3.2),
        extension: {
          reason: 'Supplier ranking changed in the trigger window',
          previousCloseAt: hours(-3),
          newCloseAt: hours(-2.5),
        },
      },
      {
        carrierName: 'Hapag-Lloyd',
        freight: '1620.00',
        origin: '185.00',
        destination: '245.00',
        transitTimeDays: 22,
        validUntil: '2027-02-15',
        submittedAt: hours(-2.2),
        extension: {
          reason: 'Supplier ranking changed in the trigger window',
          previousCloseAt: hours(-2.5),
          newCloseAt: hours(-2),
        },
      },
    ],
  },
];

try {
  for (const auction of auctions) {
    await seedRfq(auction);
  }
} finally {
  await prisma.$disconnect();
}

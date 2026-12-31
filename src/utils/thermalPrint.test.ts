import { describe, expect, it } from 'vitest';
import { buildEscPosReceiptLines, isPrivateLanIpv4 } from './thermalPrint';
import type { Invoice } from '../schemas/erpSchemas';

describe('thermalPrint SSRF protection & ESC/POS formatting', () => {
  it('accepts RFC-1918 private LAN and loopback IPv4 addresses only', () => {
    expect(isPrivateLanIpv4('192.168.1.100')).toBe(true);
    expect(isPrivateLanIpv4('10.0.0.25')).toBe(true);
    expect(isPrivateLanIpv4('172.16.5.9')).toBe(true);
    expect(isPrivateLanIpv4('127.0.0.1')).toBe(true);
  });

  it('blocks cloud metadata, public IPs, and hostnames (SSRF prevention)', () => {
    expect(isPrivateLanIpv4('169.254.169.254')).toBe(false);
    expect(isPrivateLanIpv4('8.8.8.8')).toBe(false);
    expect(isPrivateLanIpv4('172.32.0.1')).toBe(false);
    expect(isPrivateLanIpv4('printer.local')).toBe(false);
    expect(isPrivateLanIpv4('192.168.1.999')).toBe(false);
  });

  it('formats 42-column 80mm receipt without leaking avgCost or profit', () => {
    const invoice: Invoice = {
      id: 'INV-2050',
      date: '2026-12-31',
      customerId: 'c1',
      customerName: 'Karachi Motors',
      isWalking: false,
      status: 'posted',
      paymentMethod: 'Credit',
      paidAmount: 10000,
      subtotal: 44000,
      totalProfit: 14000,
      lines: [
        {
          productId: 'p1',
          productName: '26*25 5r',
          brand: 'King',
          size: '26*25',
          godam: '1FA',
          unitMode: 'pc',
          qty: 2,
          weightKg: 10,
          sellRate: 22000,
          avgCostSnapshot: 15000,
          lineTotal: 44000,
          lineProfit: 14000,
        },
      ],
    };

    const lines = buildEscPosReceiptLines(invoice, {
      shopName: 'Umair Autos',
      address: 'Madina Plaza, Karachi',
      phone: '+92 333 3018956',
      secondaryPhone: '',
    });
    const text = lines.join('\n');

    expect(text).toContain('UMAIR AUTOS');
    expect(text).toContain('INV-2050');
    expect(text).toContain('Total Pieces');
    expect(text).toContain('2 pcs');
    expect(text).toContain('Rs 44,000');
    expect(text).not.toContain('15,000');
    expect(text).not.toContain('14,000');
    expect(text).not.toContain('1FA');
  });
});

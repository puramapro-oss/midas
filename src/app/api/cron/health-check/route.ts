// =============================================================================
// MIDAS — Health Check CRON
// Verifie tous les services: Kraken public, Claude, Stripe, Supabase, Redis
// Utilise les circuit breakers pour chaque verification
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getCircuitBreaker, getServiceStatus } from '@/lib/circuit-breaker';
import { redis } from '@/lib/cache/upstash';
import { getIntegrationConfiguration, getRequiredEnvironmentErrors } from '@/lib/integrations/registry';
import { assertCronAuth } from '@/lib/cron-auth';

type ServiceStatus = 'up' | 'down' | 'degraded' | 'configured' | 'not_configured' | 'not_probed' | 'disabled';

interface ServiceCheck {
  status: ServiceStatus;
  latencyMs: number;
  error?: string;
  evidence: 'configuration_only' | 'read_only_probe' | 'none';
}

interface HealthCheckResponse {
  success: boolean;
  status: 'healthy' | 'degraded' | 'unhealthy';
  services: Record<string, ServiceCheck>;
  circuitBreakers: Record<string, { state: string; failureCount: number }>;
  timestamp: string;
  coreStatus: 'healthy' | 'degraded';
  readiness: 'not_evaluated';
}

const KRAKEN_STATUS_URL = 'https://api.kraken.com/0/public/SystemStatus';
const STRIPE_BALANCE_URL = 'https://api.stripe.com/v1/balance';
const SERVICE_TIMEOUT_MS = 10_000;

/**
 * Verifie un service via son circuit breaker. Retourne le resultat.
 */
async function checkService(
  name: string,
  fn: () => Promise<void>
): Promise<ServiceCheck> {
  const breaker = getCircuitBreaker(name, {
    failureThreshold: 3,
    resetTimeoutMs: 60_000,
  });
  const start = Date.now();

  try {
    await breaker.execute(fn);
    return {
      status: 'up',
      latencyMs: Date.now() - start,
      evidence: 'read_only_probe',
    };
  } catch {
    return {
      status: 'down',
      latencyMs: Date.now() - start,
      error: `${name}: probe failed`,
      evidence: 'read_only_probe',
    };
  }
}

/**
 * Kraken: vérifie l'état public sans authentification ni ordre.
 */
async function checkKrakenPublic(): Promise<void> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), SERVICE_TIMEOUT_MS);
  try {
    const response = await fetch(KRAKEN_STATUS_URL, {
      cache: 'no-store',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`Kraken HTTP ${response.status}`);
    }
    const body = await response.json() as { error?: unknown; result?: { status?: unknown } };
    if (!Array.isArray(body.error) || body.error.length !== 0 || body.result?.status !== 'online') {
      throw new Error('Kraken status unavailable');
    }
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Claude/Anthropic: verifie que la cle API est configuree
 */
function checkClaude(): ServiceCheck {
  const configured = getIntegrationConfiguration().find(item => item.id === 'anthropic')!.configured;
  return { status: configured ? 'not_probed' : 'not_configured', latencyMs: 0, evidence: 'configuration_only' };
}

/**
 * Stripe: verifie en appelant l'endpoint balance
 */
async function checkStripe(): Promise<void> {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    throw new Error('STRIPE_SECRET_KEY manquante');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), SERVICE_TIMEOUT_MS);
  try {
    const response = await fetch(STRIPE_BALANCE_URL, {
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${secretKey}`,
        Accept: 'application/json',
      },
    });
    if (!response.ok) {
      throw new Error(`Stripe HTTP ${response.status}`);
    }
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Supabase: execute SELECT 1 via le service role client
 */
async function checkSupabase(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('Supabase credentials manquantes');
  }

  const supabase = createClient(url, key, {
    db: { schema: 'public' },
    auth: { persistSession: false },
  });

  const { error } = await supabase.from('profiles').select('id').limit(1);
  if (error) {
    throw new Error(`Supabase: ${error.message}`);
  }
}

/**
 * Redis/Upstash: ping
 */
async function checkRedis(): Promise<void> {
  const result = await redis.ping();
  if (result !== 'PONG') {
    throw new Error(`Redis ping retourne: ${String(result)}`);
  }
}

function checkConfiguration(): ServiceCheck {
  const errors = getRequiredEnvironmentErrors('core');
  return {
    status: errors.length ? 'not_configured' : 'configured', latencyMs: 0,
    evidence: 'configuration_only',
    ...(errors.length ? { error: `Variables manquantes: ${errors.join(', ')}` } : {}),
  };
}

export async function GET(request: NextRequest) {
  const unauthorized = assertCronAuth(request);
  if (unauthorized) return unauthorized;

  try {
    const [configuration, kraken, claude, stripe, supabase, redisCheck] = await Promise.all([
      checkConfiguration(),
      checkService('kraken-public', checkKrakenPublic),
      checkClaude(),
      process.env.STRIPE_SECRET_KEY?.trim()
        ? checkService('stripe', checkStripe)
        : { status: 'not_configured' as const, latencyMs: 0, evidence: 'none' as const },
      checkService('supabase', checkSupabase),
      checkService('redis', checkRedis),
    ]);

    const services: Record<string, ServiceCheck> = {
      configuration,
      kraken,
      binance: { status: 'disabled', latencyMs: 0, evidence: 'none' },
      claude,
      stripe,
      supabase,
      redis: redisCheck,
    };

    const allStatuses = Object.entries(services).filter(([name]) => name !== 'binance').map(([, service]) => service.status);
    const allUp = allStatuses.every((s) => s === 'up');
    const allDown = allStatuses.every((s) => s === 'down' || s === 'not_configured');

    let overallStatus: HealthCheckResponse['status'];
    if (allUp) {
      overallStatus = 'healthy';
    } else if (allDown) {
      overallStatus = 'unhealthy';
    } else {
      overallStatus = 'degraded';
    }

    // Extraire un resume des circuit breakers
    const breakerStatuses = getServiceStatus();
    const circuitBreakers: Record<string, { state: string; failureCount: number }> = {};
    for (const [name, status] of Object.entries(breakerStatuses)) {
      circuitBreakers[name] = {
        state: status.state,
        failureCount: status.failureCount,
      };
    }

    const coreDegraded = configuration.status !== 'configured' || supabase.status !== 'up' || redisCheck.status !== 'up';
    const probedDown = [kraken, stripe, supabase, redisCheck].some((service) => service.status === 'down');
    const response: HealthCheckResponse = {
      success: overallStatus === 'healthy',
      status: overallStatus,
      services,
      circuitBreakers,
      timestamp: new Date().toISOString(),
      coreStatus: coreDegraded ? 'degraded' : 'healthy',
      readiness: 'not_evaluated',
    };

    return NextResponse.json(response, {
      status: coreDegraded || probedDown ? 503 : 200,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch {
    return NextResponse.json(
      {
        success: false,
        status: 'unhealthy',
        error: 'Health check unavailable',
        timestamp: new Date().toISOString(),
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

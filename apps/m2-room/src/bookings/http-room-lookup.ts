import { AUTH_OPTIONS, type AuthOptions } from "@campus/auth";
import { INTERNAL_TOKEN_HEADER, RoomLookupV2Schema } from "@campus/contracts";
import { BadGatewayException, Inject, Injectable } from "@nestjs/common";
import { z } from "zod";
import type { RoomLookupPort } from "./room-lookup.port";

const ENVELOPE = z.object({ success: z.literal(true), data: z.unknown() });

/**
 * HTTP adapter for M1's internal room lookup (REQ-D2-02, REQ-M2-02). Uses the internal
 * service token and the versioned shared contract so booking validation reads one wire shape.
 */
@Injectable()
export class HttpRoomLookup implements RoomLookupPort {
  constructor(@Inject(AUTH_OPTIONS) private readonly auth: AuthOptions) {}

  async findRoom(id: string) {
    const base = process.env.M1_BASE_URL;
    if (!base) throw new BadGatewayException("M1_BASE_URL is not configured");
    let response: Response;
    try {
      response = await fetch(`${base}/api/m1/rooms/internal/${encodeURIComponent(id)}/lookup`, {
        headers: { [INTERNAL_TOKEN_HEADER]: this.auth.internalToken },
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      throw new BadGatewayException("M1 room lookup unavailable");
    }
    if (response.status === 404) return null;
    if (!response.ok) throw new BadGatewayException("M1 room lookup failed");
    const envelope = ENVELOPE.safeParse(await response.json().catch(() => null));
    if (!envelope.success) throw new BadGatewayException("M1 room lookup response invalid");
    const room = RoomLookupV2Schema.safeParse(envelope.data.data);
    if (!room.success) throw new BadGatewayException("M1 room lookup response invalid");
    return room.data;
  }
}

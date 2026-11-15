#pragma once
// Level-of-detail policy for position updates (used by the KMP_INTEREST_LOD build).
//
// A client does not need every entity at the full 20 Hz. The server asks this function, per client and per entity,
// how often to send. Measurements (docs/DESIGN.md 11.2) show why two different inputs matter:
//   * distance helps when players are spread out (zone filtering cut demand by 88% in the clustered case);
//   * distance cannot help when everyone is in one place (a hub: every entity is at distance 0), where only knowing
//     how crowded the client's view is lets the server hold the total within a budget.
//
//   zoneDistance  : zones between the entity and the client's own zone (0 = same zone, 1 = the ring around it ...).
//                   A zone is KMP_ZONE_SIZE (750) units wide. Entities beyond kLodScanRadius are not even considered.
//   moving        : whether the entity is moving (a standing entity changes nothing worth sending often).
//   entitiesInView: how many other players' entities lie within kLodScanRadius of this client (its "crowd").
//
//   returns       : the send period in ticks. 1 = every tick (20 Hz), 2 = 10 Hz, 4 = 5 Hz, 20 = once a second.
//                   0 or less = never send this entity to this client.
//
// Entities are staggered across ticks by id, so an entity with period 4 is not sent on the same tick as all its peers.
//
// Useful numbers: each update costs 28 bytes, so one entity at 20 Hz costs 560 bytes/s per client. The stock server
// caps total upload at 2 MB/s, i.e. about 3,700 entity-views per second across ALL clients (about 36 per client at 104).
namespace kmp {

constexpr int kLodScanRadius = 3;

inline int UpdatePeriodTicks(int zoneDistance, bool moving, int entitiesInView) {
    // TODO(human): choose the policy. Until you do, this reproduces the plain interest-management variant:
    // everything in the neighbouring ring at full rate, nothing beyond it, regardless of moving or crowding.
    (void)moving; (void)entitiesInView;
    return zoneDistance <= 1 ? 1 : 0;
}

}  // namespace kmp

---
name: delivery-retry-review
description: Review retries and partial delivery in existing BullMQ workers and transactional outbox consumers.
---

# Delivery retry review

Follow the producer, persisted intent, outbox relay, BullMQ job and provider response. Identify the retry unit and the durable record that distinguishes a completed side effect from work still outstanding.

For fan-out, exercise a successful device and a transient failure in the same run. Retry from the persisted state and assert provider calls per device. Check terminal failures, exhausted attempts, and the crash window between provider acceptance and local acknowledgement. Inspect test/push.test.ts and test/integration/notification-delivery.integration.test.ts for existing coverage.

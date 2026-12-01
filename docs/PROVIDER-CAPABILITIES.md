# Provider capabilities

The matrix distinguishes documented API surfaces, local adapter implementation, and live verification. Kavosh has no live provider observations yet.

| Provider | Documented capabilities | Permissions and limitations | Adapter | Live verification |
|---|---|---|---|---|
| Telegram Bot API | Channel posts and edits through webhook or polling, supported group message updates, chat metadata and permitted files | An eligible bot and chat configuration are required. Webhook and polling are mutually exclusive. Telegram documents a 24-hour ceiling on queued updates. Reactions have separate administrator and subscription requirements. Arbitrary history and screenshots have no documented collection method in this API. | Pending | BLOCKED |
| Telegram MTProto | User-authorized API client surface | Own API credentials, explicit user and source authorization, and platform review before enabling collection. No automatic joining. History, media, metrics and deletion behavior still require adapter-specific qualification. | Pending | BLOCKED |
| Instagram API with Instagram Login | Official login and permission-scoped professional-account operations | Meta app, authorized professional account and applicable scopes and review. Qualify eligible accounts, media, metadata, insights, historical windows, quotas and token lifecycle before enabling collection. | Pending | BLOCKED |

Evaluate setup, source resolution, metadata, text, media, metrics, screenshots, history, quotas, revocation and diagnostics independently. Expose unavailable, unsupported and access-denied outcomes explicitly.

- Telegram documents update retention, chat methods, file retrieval and webhook verification. [Telegram Bot API](https://core.telegram.org/bots/api)
- MTProto clients need their own API ID. Telegram publishes content licensing and AI restrictions that extend to deployment of AI technology. Keep Telegram-derived content excluded from AI processing until applicability and authorization are resolved in the required platform review. [Creating a Telegram application](https://core.telegram.org/api/obtaining_api_id), [Telegram API terms](https://core.telegram.org/api/terms)
- Meta documents Instagram Login and its permission model. The adapter will request the minimum applicable permissions after a review of the target account types and actions. [Meta Instagram API changelog](https://developers.facebook.com/docs/instagram/platform/instagram-api/changelog/)

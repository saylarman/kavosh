# Provider capabilities

The matrix distinguishes documented API surfaces, local adapter implementation, and live verification. Kavosh has no live provider observations yet.

| Provider | Documented capabilities | Permissions and limitations | Adapter | Live verification |
|---|---|---|---|---|
| Telegram Bot API | Channel posts and edits through webhook or polling, supported group message updates, chat metadata and permitted files | An eligible bot and chat configuration are required. Webhook and polling are mutually exclusive. Telegram documents a 24-hour ceiling on queued updates. Reactions have separate administrator and subscription requirements. Arbitrary history and screenshots have no documented collection method in this API. | Webhook, metadata and member counts, protected supported observation attachments and eligible profile photos | BLOCKED |
| Telegram MTProto | User-authorized API client surface | Own API credentials, explicit user and source authorization, and platform review before enabling collection. No automatic joining. History, media, metrics and deletion behavior still require adapter-specific qualification. | Pending | BLOCKED |
| Instagram API with Instagram Login | Official login and permission-scoped professional-account operations | Meta app, authorized professional account and applicable scopes and review. Qualify media files, insights and historical access separately. | OAuth, account authorization, manual/scheduled credential refresh and bounded professional-account post traversal | BLOCKED |

Evaluate setup, source resolution, metadata, text, media, metrics, screenshots, history, quotas, revocation and diagnostics independently. Expose unavailable, unsupported and access-denied outcomes explicitly.

- Telegram documents update retention, chat methods, file retrieval and webhook verification. [Telegram Bot API](https://core.telegram.org/bots/api)
- MTProto clients need their own API ID. Telegram publishes content licensing and AI restrictions that extend to deployment of AI technology. Keep Telegram-derived content excluded from AI processing until applicability and authorization are resolved in the required platform review. [Creating a Telegram application](https://core.telegram.org/api/obtaining_api_id), [Telegram API terms](https://core.telegram.org/api/terms)
- Meta documents Instagram Login and its permission model. The adapter will request the minimum applicable permissions after a review of the target account types and actions. [Meta Instagram API changelog](https://developers.facebook.com/docs/instagram/platform/instagram-api/changelog/)

## Collection capability qualification

The Telegram connection probe uses the official `getMe` endpoint. A source access check resolves a public username with `getChat` and checks the bot's own administrator membership with `getChatMember`. The app stores the result and invalidates it if the credential changes or the connection is disconnected. Provider observations still require a separately authorized collector. [Telegram Bot API](https://core.telegram.org/bots/api#getme)

| Capability | Telegram Bot API | Authorized MTProto | Instagram API |
|---|---|---|---|
| Profile metadata | CONDITIONAL | UNVERIFIED | UNVERIFIED |
| Biography and description | CONDITIONAL | UNVERIFIED | UNVERIFIED |
| Profile image | CONDITIONAL | UNVERIFIED | UNVERIFIED |
| Content text | CONDITIONAL, future eligible updates | UNVERIFIED | UNVERIFIED |
| Media | CONDITIONAL, eligible file and access policy | UNVERIFIED | UNVERIFIED |
| View counts | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Engagement metrics | CONDITIONAL, selected administrator reaction subscriptions | UNVERIFIED | UNVERIFIED |
| Historical content | UNAVAILABLE for arbitrary Bot API history | UNVERIFIED | UNVERIFIED |
| Evidence capture | UNAVAILABLE through the Bot API | UNVERIFIED | UNVERIFIED |
| Channel access | CONDITIONAL, bot membership and product administrator gate | UNVERIFIED | UNAVAILABLE as a Telegram capability |
| Group access | CONDITIONAL, only authorized eligible bot access | UNVERIFIED | UNAVAILABLE as a Telegram capability |

This table records interface qualification at the start of collection work. The current adapter status appears in the provider summary and dated checkpoints below. Controlled test transports use synthetic fixtures. Live production capability and permission behavior remain unverified.


## Telegram metadata refresh

A confirmed bot can refresh the title and description of an accessible Telegram channel or supergroup. The worker verifies access and the immutable chat ID before requesting metadata. Manual and scheduled runs use this capability. Historical message retrieval is unavailable through this operation. Live-provider acceptance remains pending.

The same refresh records the provider-reported member count. The adapter calls Telegram only after source authorization and immutable-chat validation. A denied count stays unavailable and a reported zero is recorded as zero. Collection history exposes this count under the existing source and connection grants. [Telegram getChatMemberCount](https://core.telegram.org/bots/api#getchatmembercount)

## Claude intelligence adapter

The provider adapter supports catalogue discovery and bounded structured summarization through fixed HTTPS endpoints. Structured-output availability comes from provider-returned metadata. The tenant administration route uses catalogue discovery to verify a configured credential and does not send monitored content. The summarization adapter is fixture-tested and is not wired to dispatch. [Models API](https://platform.claude.com/docs/en/api/models/list) and [Messages API](https://platform.claude.com/docs/en/api/messages/create).

The worker now supports explicit manual Claude inference for the pinned Haiku 4.5 snapshot, requiring KAVOSH_ALLOW_EXTERNAL_ANALYSIS=1 on both API and worker, an enabled organization configuration, current administrator rights, current source access and 200300 available tokens. Requests contain the bounded observation excerpt. The reservation ceiling uses the documented 200K context and the request sets a 300-token output limit. The worker does not resend a request with an unresolved provider outcome. [Model specification](https://platform.claude.com/docs/en/models/haiku-4-5/overview). Live acceptance remains pending.
### Instagram professional-account onboarding

The Instagram Business Login flow is implemented for personal ownership of an authorized professional account. Its callback validates session-bound, expiring, single-use state and the `instagram_business_basic` grant, then stores an encrypted long-lived credential with provider-reported expiry. Reauthorization reuses the owner’s existing connection. The source probe authorizes only the account returned for that token. Set `KAVOSH_INSTAGRAM_APP_ID`, `KAVOSH_INSTAGRAM_APP_SECRET` and `KAVOSH_INSTAGRAM_GRAPH_VERSION` in the ignored environment, with the exact HTTPS `/api/v1/instagram/oauth/callback` redirect registered under `PUBLIC_ORIGIN`. Live acceptance is blocked pending approved configuration and an authorized professional account. Automated refresh, media, insights and collection remain open. [Meta Business Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login)
### Revision 19 Instagram collection

The shared collection worker can fetch one bounded page of the connected professional account's posts using the fixed Graph host. It stores captions, provider IDs, publication timestamps, recognized media categories, valid permalinks and reported engagement when the component counts are available. The next-page cursor is persisted transactionally. Provider next URLs are never followed. Media binaries, refresh scheduling and live acceptance remain open.

## Revision 20 application capability registry

The source profile displays the application registry in Persian and English. Its states describe Kavosh availability and permission boundaries. Live qualification remains tracked separately. Telegram Bot API can collect supported observation attachments and eligible profile photos. The worker permits JPEG, PNG, MP4 and downloadable PDF within the configured maximum of 5 MiB. MTProto remains unavailable in Kavosh. Instagram tracks publication watermarks and follows up to five bounded pages per scheduled slot. Automatic Claude requires explicit selection of an owned, authorized Instagram source and the existing external-analysis gates.

Instagram owners can refresh known-age, unexpired credentials exchanged under the supported Business Login flow. The provider requires a long-lived token at least 24 hours old and the basic permission. The native worker attempts bounded rotation near expiry using the same lease and encrypted writeback. Unknown-age credentials require reauthorization before the application can safely qualify them for refresh. The existing inbox delivers expiration notices to the current connection owner. Live acceptance remains open. [Meta Business Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login#refresh-a-long-lived-token)

Migrations 049 and 051 handle JPEG from owned Instagram IMAGE posts and MP4 from owned VIDEO posts when the official media object provides a URL. The worker verifies the media ID, owner and expected type. It allows only validated Meta CDN destinations and checks file signatures and sizes up to 5 MiB. Signed CDN URLs remain in memory. Profile images, larger video files and live CDN variation remain open. [Meta Instagram Media reference](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media)

Migration 053 adds Instagram album child enumeration under a confirmed owned parent. It processes at most two pages and 20 observed positions, requires a recognized child type and verifies individual ownership and membership in the album before protected persistence. Missing provider fields and enumeration caps are reflected as incomplete or unavailable. The official sample guarantees child IDs. Live field availability remains unverified. [Meta album children reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-media/children)

Migration 054 reads authorized account name, biography, available follower count and JPEG profile media through the Instagram User node. Capture time reflects retrieval rather than the earlier metadata request. The shared protected viewer includes historical images and current authorization. Provider omissions and CDN variation remain live qualification gates. [Meta Instagram User](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user)

# GroupVote

GroupVote is an iOS and Android app that helps small groups make a decision without creating accounts. A host asks a question and shares an invite code. Participants suggest options, vote when nominations close, and return to see the outcome.

It’s designed for decisions like where to eat, what to do this weekend, or which date works best. The group gets one place to collect suggestions and count votes.

## Mobile preview

| Create a vote | Join a vote | Open a room |
| :---: | :---: | :---: |
| <img src="docs/screenshots/create-vote.png" alt="Create a vote" width="220"> | <img src="docs/screenshots/join-vote.png" alt="Join a vote" width="220"> | <img src="docs/screenshots/reopen-room.png" alt="Open a room with a private access code" width="220"> |

| Host nominations | Guest nominations |
| :---: | :---: |
| <img src="docs/screenshots/host-nomination.png" alt="Host nomination screen with invite panel" width="220"> | <img src="docs/screenshots/guest-nomination.png" alt="Guest nomination screen" width="220"> |

| Voting | Results |
| :---: | :---: |
| <img src="docs/screenshots/voting.png" alt="Ballot with an option selected" width="220"> | <img src="docs/screenshots/results.png" alt="Winner and voter participation" width="220"> |

## How it works

1. **Create.** The host sets a question, a participant limit that includes the host, and separate deadlines for nominations and voting.
2. **Join and nominate.** Entering an invite code and submitting a display name claims a slot if space is available. Each participant can save one nomination and revise it until nominations close.
3. **Vote.** The room switches to voting at the nomination deadline. Each participant can save one vote and change it until voting closes.
4. **See the result.** The room shows the winning option, a tie, or a no-votes outcome, along with the tally and participation count. A private access code lets a participant reopen that room as the same participant for up to three days.

## Architecture

```mermaid
flowchart LR
    Mobile["iOS and Android · Expo / React Native"]
    API["Fastify API · TypeScript"]
    DB["PostgreSQL"]
    Store["Expo SecureStore"]

    Mobile -->|JSON over HTTP| API
    API -->|SQL| DB
    Mobile -->|Stores room credentials| Store
```

The mobile app uses React Native and TypeScript for both platforms. One room screen renders nominations, voting, or results based on the phase returned by Fastify. PostgreSQL stores rooms, memberships, nominations, and ballots. In local development, Docker Compose runs PostgreSQL.

## Design decisions

| Consideration | Decision |
| --- | --- |
| Keep joining simple without accounts | Use a shareable invite code to join and a separate private access code to return. The private code identifies one membership in one room. The API stores a hash of the credential, and the mobile app uses SecureStore for local storage. |
| Share an invite freely while enforcing capacity | Opening or receiving an invite reserves nothing. The join transaction locks the room row while checking capacity and inserting the membership, so simultaneous requests can’t claim the same final slot. |
| Keep the decision moving even if the room doesn’t fill | Joining and nominations end at the nomination deadline. The API derives the phase (Potential for caching here if app grows to ensure less request hits the DB) from the stored deadlines. The app refreshes room status to show the next phase. |
| Let participants change their minds | PostgreSQL enforces one nomination and one ballot per membership. Submitting again within the relevant phase updates the existing record. |
| Keep infrastructure small | Start with a single API and PostgreSQL. Durable storage lets people resume after closing the app and gives the API one place to enforce capacity and submission rules. |

## API overview

| Method and route | Purpose |
| --- | --- |
| `GET /health` | Check that the API can reach PostgreSQL. |
| `POST /rooms` | Create a room and its host membership. Return the invite code and host credential. |
| `POST /rooms/join` | Join using an invite code and display name. Return the guest credential. |
| `GET /rooms/:roomId` | Read the room question, participant count, deadlines, and current phase. |
| `POST /rooms/:roomId/nominations` | Save or replace the participant’s nomination. |
| `GET /rooms/:roomId/nominations` | List the options in the room. |
| `PUT /rooms/:roomId/ballot` | Save or update the participant’s vote. |
| `GET /rooms/:roomId/results` | Return the final tally after voting closes. |

Room-specific routes use `Authorization: Bearer <room credential>`.

## Project layout

| Path | Contents |
| --- | --- |
| `apps/mobile/` | Expo app and Paper Ballot UI |
| `apps/api/` | Fastify API and PostgreSQL migrations |
| `compose.yaml` | Local PostgreSQL setup |


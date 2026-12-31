# My Garage

**A maintenance tracker that captures receipts, stores service records, and tracks upcoming repairs.**

A service invoice often comes with recommendations that aren't completed. My Garage keeps track of what was done and separates the recommendations into future repairs for budgeting purposes. It also keeps track of the exact specs on your cars to you can look up parts for DIY repairs or upgrades and know exactly what fits and what doesn't.

**[Download the 21-second walkthrough (MP4)](https://github.com/jeff-pierce/my-garage/raw/refs/heads/main/media/my-garage.mp4)** · Silent with captions · Fictional data

![Walkthrough of a sample receipt becoming a service record and a cabin filter reminder](media/preview.gif)

## From receipt to reminder

The sample invoice shows $124.95 paid for an oil change and tire rotation. The shop also recommended a cabin filter. After you confirm the visit, My Garage records the completed work and schedules a separate reminder for the filter.

| Garage overview | Receipt review | Follow-up reminder |
| --- | --- | --- |
| [![Five fictional garage items](media/garage.png)](media/garage.png) | [![Sample invoice with provider, mileage and payment](media/review.png)](media/review.png) | [![Cabin filter replacement reminder](media/reminders.png)](media/reminders.png) |

## Try the demo in two minutes

Use Node.js 24 and npm. Fork or download this repository, open the project folder in a terminal and run

```sh
npm ci --ignore-scripts --omit=optional
npm start
```

Open [My Garage on your computer](http://127.0.0.1:4183). No account, API key or paid service is required.

1. Choose **Scan receipt** and **Try sample receipt**. Review the prefilled service details.
2. Choose the **2019 Honda Odyssey** if prompted. Compare the oil change and tire rotation with the deferred cabin filter replacement.
3. Confirm the details and save. Open **Records** to see the visit and **Reminders** to find the follow-up.
4. Try the sample again to see duplicate prevention. Stop the server with Ctrl+C to reset the demo.

## Product decisions

| Problem | Design choice |
| --- | --- |
| A quote can look like a completed repair | Separate completed and deferred work. Ask for confirmation before updating the vehicle. |
| An old receipt can lower the current odometer | Retain the visit in history and protect the newer reading. |
| The same document can be filed twice | Check file contents, then check the provider and invoice number. |
| A reminder can be dismissed without completing the work | Track recall status separately and allow reopening. |

## How it works

I built My Garage with ChatGPT and iterated on the workflows using Codex and Claude Code. The interface uses HTML, CSS and JavaScript. A Worker handles validation, history and document review. PDF.js reads supported CARFAX printouts in the browser.

The private app uses the OpenAI API on request and checks separate estimates with a second pass. This local demo uses a fixed sample response and in-memory storage. It never uses your API key. Use fictional documents only. The preview is intended for localhost and has no production authentication or durable storage.

## Run the tests

```sh
npm test
```

The tests cover records, recall status, duplicate detection, mileage protection, receipt review and CARFAX import. API responses are simulated. Start with `worker/page.html` for the interface, `worker/index.js` for validation and `scripts/preview.mjs` for the demo server.

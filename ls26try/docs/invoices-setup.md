# LiveSuite invoice manager
Admin > BOOKINGS > Invoices. Uses the selected Firebase project and existing owner authentication. Invoice documents are separate from public upcomingEvents and venues. The page reads at most 50 invoices per request; search and totals are scoped to loaded records. No invoice listeners. Booking lookup is explicit and uses the existing reference cache; the private fee is fetched only for the selected gig.

## Required production Firebase setup
The repository includes a production-candidate rules file, not a confirmed copy of the deployed rules. Merge this block into the existing Firestore rules inside the database documents match, using the existing trusted owner predicate. Do not replace unrelated rules. Check overlapping wildcard grants and verify anonymous and non-owner access is denied.

```
    // Private invoice records: never exposed to public websites or members.
    match /invoices/{invoiceId} {
      allow read: if isOwner();
      allow create, update: if isOwner()
        && request.resource.data.number == invoiceId
        && request.resource.data.currency == 'EUR'
        && request.resource.data.status in ['draft', 'issued', 'paid', 'void']
        && request.resource.data.items is list
        && request.resource.data.items.size() > 0
        && request.resource.data.items.size() <= 50
        && request.resource.data.totalCents is int
        && request.resource.data.totalCents >= 0;
      allow delete: if false;
    }
```

No new composite indexes are required with standard indexing. Confirm owner read/create/update, duplicate number rejection, non-owner/anonymous denial, cross-device edits, print preview, and linked booking prefill. Existing saved invoice numbers are immutable; void instead of deleting. The editor does not issue fiscal receipts or determine applicable VAT. VAT rates and wording are supplied by the owner; review before issuing. No production Firebase rules deployment or live records are created by this commit.

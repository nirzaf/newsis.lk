# User management and permissions

[Release Notes](../../README.md) › [User Guide](../README.md) › User management and permissions

**For authorised team administrators.** Start with the employee's approved duties, work email and an independent reviewer. Portal rights, commerce rights and Field Sales assignments are separate.

## Invite a commerce colleague

1. Open **QTS Commerce → Settings → Users → Invite user**. Confirm there is no active user or pending invitation for the email.
2. Enter the work email. Where role selection is enabled, choose the least access needed. Review [Roles and Policies](../admin-reference.md) before granting a new permission. A job title in this guide does not create a system role.
3. Send one invitation. Check its pending status. The colleague should use the newest invitation, set their own password and open **Settings → My profile** to check access and any available two-factor options.
4. Verify a permitted task and a restricted task with a test account. For a support colleague check order lookup and confirm they cannot capture money unless specifically authorised.
5. If an invitation fails, check the address and delivery status before resending. Check **Settings → Audit logs** where enabled. Never forward an invite to another employee.

## Provision ERPNext access

1. A System Manager opens **Management → User** or searches Desk for **User**. Start a new record. Enter **Email** and **First Name**, check **Enabled**, and choose the approved user type. Staff using Desk need system access. Website-only access has different menus.
2. Set the authorised roles in the user's roles list. Apply relevant company and warehouse restrictions using the site's user permissions. Save and follow the site's invitation procedure.
3. Verify the staff login on the portal host. A readable Item does not imply permission to change it or submit a stock count. Check create, write, submit and cancel separately.
4. For a representative also complete [route, vehicle and device setup](../15-field-sales/README.md). At departure reconcile pending work before disabling access and revoking devices. Retain records for audit.

**Field checks.** Email identifies the user. A display name alone is insufficient. Role and company scope depend on duties. Optional profile details cannot grant access. Missing role controls require the site administrator. [Resolve login problems](../19-troubleshooting/README.md).

---

[← Previous · Getting started](../01-getting-started/README.md) | [Back to User Guide](../README.md) | [Next · Shopping and checkout on NEWSIS.lk →](../03-storefront/README.md)

[Back to Release Notes](../../README.md) · [Feature index](../feature-index.md) · [Glossary](../glossary.md)

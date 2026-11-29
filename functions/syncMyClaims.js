import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as logger from 'firebase-functions/logger';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

// Sätter custom claims (admin/superadmin) på den inloggade Firebase Auth-användaren
// utifrån employees-dokumentet. Anropas av klienten direkt efter login.
export const syncMyClaims = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Innlogging kreves');
  const db = getFirestore();
  const email = request.auth.token.email;
  let emp = null;
  if (email) {
    const snap = await db.collection('employees').where('email', '==', email).limit(1).get();
    if (!snap.empty) emp = snap.docs[0].data();
  }
  if (!emp) {
    const byUid = await db.collection('employees').doc(request.auth.uid).get();
    if (byUid.exists) emp = byUid.data();
  }
  const admin = !!(emp && (emp.isAdmin || emp.isSuperadmin));
  const superadmin = !!(emp && emp.isSuperadmin);
  await getAuth().setCustomUserClaims(request.auth.uid, { admin, superadmin });
  logger.info('syncMyClaims', { uid: request.auth.uid, email, admin, superadmin });
  return { admin, superadmin };
});

// Låter superadmin nollställa en anställds Firebase Auth-lösenord (återställning).
export const resetAuthPassword = onCall(async (request) => {
  if (!request.auth || !request.auth.token.superadmin) {
    throw new HttpsError('permission-denied', 'Krever superadmin-claim');
  }
  const { email, newPassword } = request.data || {};
  if (!email || !newPassword) throw new HttpsError('invalid-argument', 'email og newPassword kreves');
  const user = await getAuth().getUserByEmail(email);
  await getAuth().updateUser(user.uid, { password: newPassword });
  logger.info('resetAuthPassword', { email });
  return { ok: true };
});

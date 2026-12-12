import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/mock_bodies.dart';
import 'package:malas/model/account.dart';

void main() {
  test('readsTheOwnerAndTheirStore', () {
    final account = Account.fromJson(
      mockBodiesByRoute['GET /auth/me']! as Map<String, Object?>,
    );

    expect(account.user.phone, '+6281234567890');
    expect(account.store.businessTypes, {BusinessType.makananMinuman});
    expect(account.store.plan, Plan.gratis);
    expect(account.store.closedDays, {DateTime.sunday});
    expect(account.store.reminderTime, '20:00');
    expect(account.isSetUp, isTrue);
  });

  test('isNotSetUpUntilTheOwnerConsents', () {
    const store = Store(
      id: 'store-1',
      name: 'Warung Bu Sari',
      businessTypes: {BusinessType.makananMinuman},
      plan: Plan.gratis,
      trialEndsAt: null,
    );
    User userWithConsent(String? consentAt) => User(
      id: 'user-1',
      name: 'Bu Sari',
      phone: '+6281234567890',
      consentAt: consentAt,
    );

    expect(Account(user: userWithConsent(null), store: store).isSetUp, isFalse);
    expect(
      Account(
        user: userWithConsent('2026-11-15T09:00:00Z'),
        store: store,
      ).isSetUp,
      isTrue,
    );
  });

  test('theTrialIsOverOnlyAfterItsEndOnTheFreePlan', () {
    final trialEndsAt = DateTime.utc(2026, 11, 25);
    Store storeOn(Plan plan) => Store(
      id: 'store-1',
      name: 'Warung',
      businessTypes: const {BusinessType.jasa},
      plan: plan,
      trialEndsAt: trialEndsAt,
    );
    final dayBefore = DateTime.utc(2026, 11, 24);
    final dayAfter = DateTime.utc(2026, 11, 26);

    expect(storeOn(Plan.gratis).isTrialOverAt(dayBefore), isFalse);
    expect(storeOn(Plan.gratis).isTrialOverAt(dayAfter), isTrue);
    expect(storeOn(Plan.pro).isTrialOverAt(dayAfter), isFalse);
  });

  test('theStoresDayChangesAtItsOwnHourNotAtMidnight', () {
    String dayAt(DateTime now, {int dayChangeHour = 4}) =>
        businessDateAt(now, dayChangeHour: dayChangeHour);

    expect(dayAt(DateTime(2026, 12, 13, 1)), '2026-12-12');
    expect(dayAt(DateTime(2026, 12, 13, 3, 59)), '2026-12-12');
    expect(dayAt(DateTime(2026, 12, 13, 4)), '2026-12-13');
    expect(dayAt(DateTime(2027, 1, 1, 1)), '2026-12-31');
    expect(dayAt(DateTime(2026, 12, 13), dayChangeHour: 0), '2026-12-13');
  });

  test('rejectsAnUnknownBusinessType', () {
    expect(() => BusinessType.fromWire('WARNET'), throwsFormatException);
  });
}

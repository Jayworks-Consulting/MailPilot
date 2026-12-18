// Languages for the pages and wording people outside the team see: unsubscribe and preference pages, signup forms,
// the public archive, "not found" pages and the default words in an email footer.
//
// What is NOT translated: anything the team writes themselves (subjects, email bodies, form titles, survey questions),
// and the admin app, which stays in English. A client picks one language, or "match each visitor's browser".
//
// Languages marked draft were written without a native reviewer. Have a speaker read them before you rely on them.
import { getSetting, setSetting } from './db.js';

export const LANGS = {
  en: { name: 'English' },
  fr: { name: 'Français' },
  es: { name: 'Español' },
  pt: { name: 'Português' },
  de: { name: 'Deutsch' },
  ar: { name: 'العربية', dir: 'rtl' },
  ha: { name: 'Hausa', draft: true },
  yo: { name: 'Yorùbá', draft: true },
  ig: { name: 'Igbo', draft: true },
};

const EN = {
  'unsub.title': 'Unsubscribe', 'unsub.ask': 'Unsubscribe from our emails?', 'unsub.yes': 'Yes, unsubscribe me',
  'unsub.done': 'You have been unsubscribed.', 'unsub.done2': 'You will not receive any more emails from us.',
  'prefs.title': 'Your email preferences', 'prefs.intro': 'Choose what you would like to keep receiving.', 'prefs.save': 'Save my choices',
  'prefs.all': 'Unsubscribe me from everything', 'prefs.saved_title': 'Saved', 'prefs.saved': 'Your choices are saved.',
  'prefs.saved2': 'Thank you. You will only get the emails you kept.', 'prefs.change': 'Change them again',
  'own.label': 'Your data:', 'own.download': 'download a copy', 'own.delete': 'delete it',
  'na.title': 'Not available', 'na.head': 'This is not available.', 'na.export': 'Please contact the sender to ask for a copy of your data.', 'na.erase': 'Please contact the sender to ask for your data to be deleted.',
  'erase.title': 'Delete my data', 'erase.ask': 'Delete everything we hold about you?', 'erase.explain': 'This removes your details, your subscriptions and your email history. It cannot be undone.',
  'erase.no': 'No, go back', 'erase.yes': 'Yes, delete my data', 'erase.done_title': 'Deleted', 'erase.done': 'Your data has been deleted.', 'erase.done2': 'Your email address was added to our do-not-email list, so you will not be contacted again.',
  'notfound': 'Not found', 'link.unknown': 'Link not recognised', 'email.gone': 'This email is no longer available', 'email.unpublished': 'That email is not published',
  'form.first': 'First name', 'form.email': 'Email address', 'form.email_ph': 'Your email address', 'form.subscribe': 'Subscribe', 'form.choose': 'Choose…',
  'form.confirm_note': 'You will get an email to confirm.', 'form.fine': 'Unsubscribe any time.', 'form.error': 'Something went wrong. Please try again.',
  'archive.title': 'Email archive', 'archive.empty': 'Nothing has been published yet.', 'archive.rss': 'RSS feed', 'archive.nosubject': '(no subject)',
  'footer.link': 'Unsubscribe', 'footer.intro': 'You are receiving this email because you subscribed to our list.', 'footer.noreply': 'This is an automated message and replies are not monitored.',
  'footer.stop': 'To stop receiving these emails, unsubscribe here:', 'view.text': 'View this email in your browser',
};

const CATALOG = {
  en: EN,
  fr: {
    'unsub.title': 'Se désabonner', 'unsub.ask': 'Se désabonner de nos e-mails ?', 'unsub.yes': 'Oui, me désabonner',
    'unsub.done': 'Vous êtes désabonné(e).', 'unsub.done2': 'Vous ne recevrez plus d’e-mails de notre part.',
    'prefs.title': 'Vos préférences e-mail', 'prefs.intro': 'Choisissez ce que vous souhaitez continuer à recevoir.', 'prefs.save': 'Enregistrer mes choix',
    'prefs.all': 'Me désabonner de tout', 'prefs.saved_title': 'Enregistré', 'prefs.saved': 'Vos choix sont enregistrés.',
    'prefs.saved2': 'Merci. Vous ne recevrez que les e-mails que vous avez gardés.', 'prefs.change': 'Les modifier à nouveau',
    'own.label': 'Vos données :', 'own.download': 'télécharger une copie', 'own.delete': 'les supprimer',
    'na.title': 'Indisponible', 'na.head': 'Ceci n’est pas disponible.', 'na.export': 'Veuillez contacter l’expéditeur pour demander une copie de vos données.', 'na.erase': 'Veuillez contacter l’expéditeur pour demander la suppression de vos données.',
    'erase.title': 'Supprimer mes données', 'erase.ask': 'Supprimer tout ce que nous détenons sur vous ?', 'erase.explain': 'Cela supprime vos coordonnées, vos abonnements et l’historique de vos e-mails. Cette action est irréversible.',
    'erase.no': 'Non, revenir', 'erase.yes': 'Oui, supprimer mes données', 'erase.done_title': 'Supprimé', 'erase.done': 'Vos données ont été supprimées.', 'erase.done2': 'Votre adresse e-mail a été ajoutée à notre liste d’exclusion : vous ne serez plus contacté(e).',
    'notfound': 'Introuvable', 'link.unknown': 'Lien non reconnu', 'email.gone': 'Cet e-mail n’est plus disponible', 'email.unpublished': 'Cet e-mail n’est pas publié',
    'form.first': 'Prénom', 'form.email': 'Adresse e-mail', 'form.email_ph': 'Votre adresse e-mail', 'form.subscribe': 'S’abonner', 'form.choose': 'Choisir…',
    'form.confirm_note': 'Vous recevrez un e-mail de confirmation.', 'form.fine': 'Désabonnement possible à tout moment.', 'form.error': 'Une erreur s’est produite. Veuillez réessayer.',
    'archive.title': 'Archive des e-mails', 'archive.empty': 'Rien n’a encore été publié.', 'archive.rss': 'Flux RSS', 'archive.nosubject': '(sans objet)',
    'footer.link': 'Se désabonner', 'footer.intro': 'Vous recevez cet e-mail car vous vous êtes abonné(e) à notre liste.', 'footer.noreply': 'Ceci est un message automatique ; les réponses ne sont pas lues.',
    'footer.stop': 'Pour ne plus recevoir ces e-mails, désabonnez-vous ici :', 'view.text': 'Voir cet e-mail dans votre navigateur',
  },
  es: {
    'unsub.title': 'Cancelar suscripción', 'unsub.ask': '¿Cancelar la suscripción a nuestros correos?', 'unsub.yes': 'Sí, cancelar mi suscripción',
    'unsub.done': 'Se ha cancelado tu suscripción.', 'unsub.done2': 'No recibirás más correos nuestros.',
    'prefs.title': 'Tus preferencias de correo', 'prefs.intro': 'Elige lo que quieres seguir recibiendo.', 'prefs.save': 'Guardar mis opciones',
    'prefs.all': 'Cancelar todas mis suscripciones', 'prefs.saved_title': 'Guardado', 'prefs.saved': 'Tus opciones se han guardado.',
    'prefs.saved2': 'Gracias. Solo recibirás los correos que has mantenido.', 'prefs.change': 'Cambiarlas de nuevo',
    'own.label': 'Tus datos:', 'own.download': 'descargar una copia', 'own.delete': 'eliminarlos',
    'na.title': 'No disponible', 'na.head': 'Esto no está disponible.', 'na.export': 'Ponte en contacto con el remitente para pedir una copia de tus datos.', 'na.erase': 'Ponte en contacto con el remitente para pedir que se eliminen tus datos.',
    'erase.title': 'Eliminar mis datos', 'erase.ask': '¿Eliminar todo lo que guardamos sobre ti?', 'erase.explain': 'Esto elimina tus datos, tus suscripciones y tu historial de correos. No se puede deshacer.',
    'erase.no': 'No, volver', 'erase.yes': 'Sí, eliminar mis datos', 'erase.done_title': 'Eliminado', 'erase.done': 'Tus datos han sido eliminados.', 'erase.done2': 'Tu dirección de correo se añadió a nuestra lista de exclusión, así que no volveremos a contactarte.',
    'notfound': 'No encontrado', 'link.unknown': 'Enlace no reconocido', 'email.gone': 'Este correo ya no está disponible', 'email.unpublished': 'Ese correo no está publicado',
    'form.first': 'Nombre', 'form.email': 'Correo electrónico', 'form.email_ph': 'Tu correo electrónico', 'form.subscribe': 'Suscribirme', 'form.choose': 'Elegir…',
    'form.confirm_note': 'Recibirás un correo para confirmar.', 'form.fine': 'Puedes darte de baja cuando quieras.', 'form.error': 'Algo salió mal. Inténtalo de nuevo.',
    'archive.title': 'Archivo de correos', 'archive.empty': 'Aún no se ha publicado nada.', 'archive.rss': 'Canal RSS', 'archive.nosubject': '(sin asunto)',
    'footer.link': 'Cancelar suscripción', 'footer.intro': 'Recibes este correo porque te suscribiste a nuestra lista.', 'footer.noreply': 'Este es un mensaje automático; las respuestas no se leen.',
    'footer.stop': 'Para dejar de recibir estos correos, cancela tu suscripción aquí:', 'view.text': 'Ver este correo en tu navegador',
  },
  pt: {
    'unsub.title': 'Cancelar subscrição', 'unsub.ask': 'Cancelar a subscrição dos nossos e-mails?', 'unsub.yes': 'Sim, cancelar a minha subscrição',
    'unsub.done': 'A sua subscrição foi cancelada.', 'unsub.done2': 'Não receberá mais e-mails nossos.',
    'prefs.title': 'As suas preferências de e-mail', 'prefs.intro': 'Escolha o que quer continuar a receber.', 'prefs.save': 'Guardar as minhas escolhas',
    'prefs.all': 'Cancelar tudo', 'prefs.saved_title': 'Guardado', 'prefs.saved': 'As suas escolhas foram guardadas.',
    'prefs.saved2': 'Obrigado. Só receberá os e-mails que manteve.', 'prefs.change': 'Alterar novamente',
    'own.label': 'Os seus dados:', 'own.download': 'transferir uma cópia', 'own.delete': 'eliminá-los',
    'na.title': 'Indisponível', 'na.head': 'Isto não está disponível.', 'na.export': 'Contacte o remetente para pedir uma cópia dos seus dados.', 'na.erase': 'Contacte o remetente para pedir a eliminação dos seus dados.',
    'erase.title': 'Eliminar os meus dados', 'erase.ask': 'Eliminar tudo o que guardamos sobre si?', 'erase.explain': 'Isto remove os seus dados, as suas subscrições e o histórico de e-mails. Não pode ser desfeito.',
    'erase.no': 'Não, voltar', 'erase.yes': 'Sim, eliminar os meus dados', 'erase.done_title': 'Eliminado', 'erase.done': 'Os seus dados foram eliminados.', 'erase.done2': 'O seu endereço foi adicionado à nossa lista de exclusão, por isso não voltará a ser contactado.',
    'notfound': 'Não encontrado', 'link.unknown': 'Ligação não reconhecida', 'email.gone': 'Este e-mail já não está disponível', 'email.unpublished': 'Esse e-mail não está publicado',
    'form.first': 'Nome próprio', 'form.email': 'Endereço de e-mail', 'form.email_ph': 'O seu endereço de e-mail', 'form.subscribe': 'Subscrever', 'form.choose': 'Escolher…',
    'form.confirm_note': 'Receberá um e-mail para confirmar.', 'form.fine': 'Pode cancelar quando quiser.', 'form.error': 'Algo correu mal. Tente novamente.',
    'archive.title': 'Arquivo de e-mails', 'archive.empty': 'Ainda não foi publicado nada.', 'archive.rss': 'Feed RSS', 'archive.nosubject': '(sem assunto)',
    'footer.link': 'Cancelar subscrição', 'footer.intro': 'Recebe este e-mail porque subscreveu a nossa lista.', 'footer.noreply': 'Esta é uma mensagem automática; as respostas não são lidas.',
    'footer.stop': 'Para deixar de receber estes e-mails, cancele aqui:', 'view.text': 'Ver este e-mail no navegador',
  },
  de: {
    'unsub.title': 'Abmelden', 'unsub.ask': 'Von unseren E-Mails abmelden?', 'unsub.yes': 'Ja, abmelden',
    'unsub.done': 'Sie wurden abgemeldet.', 'unsub.done2': 'Sie erhalten keine weiteren E-Mails von uns.',
    'prefs.title': 'Ihre E-Mail-Einstellungen', 'prefs.intro': 'Wählen Sie, was Sie weiterhin erhalten möchten.', 'prefs.save': 'Auswahl speichern',
    'prefs.all': 'Von allem abmelden', 'prefs.saved_title': 'Gespeichert', 'prefs.saved': 'Ihre Auswahl wurde gespeichert.',
    'prefs.saved2': 'Danke. Sie erhalten nur noch die E-Mails, die Sie behalten haben.', 'prefs.change': 'Erneut ändern',
    'own.label': 'Ihre Daten:', 'own.download': 'Kopie herunterladen', 'own.delete': 'löschen',
    'na.title': 'Nicht verfügbar', 'na.head': 'Das ist nicht verfügbar.', 'na.export': 'Bitte wenden Sie sich an den Absender, um eine Kopie Ihrer Daten anzufordern.', 'na.erase': 'Bitte wenden Sie sich an den Absender, um die Löschung Ihrer Daten zu beantragen.',
    'erase.title': 'Meine Daten löschen', 'erase.ask': 'Alles löschen, was wir über Sie gespeichert haben?', 'erase.explain': 'Dadurch werden Ihre Angaben, Ihre Abonnements und Ihr E-Mail-Verlauf entfernt. Das kann nicht rückgängig gemacht werden.',
    'erase.no': 'Nein, zurück', 'erase.yes': 'Ja, meine Daten löschen', 'erase.done_title': 'Gelöscht', 'erase.done': 'Ihre Daten wurden gelöscht.', 'erase.done2': 'Ihre E-Mail-Adresse wurde auf unsere Sperrliste gesetzt, damit wir Sie nicht erneut kontaktieren.',
    'notfound': 'Nicht gefunden', 'link.unknown': 'Link nicht erkannt', 'email.gone': 'Diese E-Mail ist nicht mehr verfügbar', 'email.unpublished': 'Diese E-Mail ist nicht veröffentlicht',
    'form.first': 'Vorname', 'form.email': 'E-Mail-Adresse', 'form.email_ph': 'Ihre E-Mail-Adresse', 'form.subscribe': 'Anmelden', 'form.choose': 'Auswählen…',
    'form.confirm_note': 'Sie erhalten eine E-Mail zur Bestätigung.', 'form.fine': 'Jederzeit abbestellbar.', 'form.error': 'Etwas ist schiefgelaufen. Bitte versuchen Sie es erneut.',
    'archive.title': 'E-Mail-Archiv', 'archive.empty': 'Es wurde noch nichts veröffentlicht.', 'archive.rss': 'RSS-Feed', 'archive.nosubject': '(kein Betreff)',
    'footer.link': 'Abmelden', 'footer.intro': 'Sie erhalten diese E-Mail, weil Sie sich für unsere Liste angemeldet haben.', 'footer.noreply': 'Dies ist eine automatische Nachricht; Antworten werden nicht gelesen.',
    'footer.stop': 'Um diese E-Mails nicht mehr zu erhalten, melden Sie sich hier ab:', 'view.text': 'Diese E-Mail im Browser ansehen',
  },
  ar: {
    'unsub.title': 'إلغاء الاشتراك', 'unsub.ask': 'هل تريد إلغاء الاشتراك في رسائلنا؟', 'unsub.yes': 'نعم، ألغِ اشتراكي',
    'unsub.done': 'تم إلغاء اشتراكك.', 'unsub.done2': 'لن تصلك أي رسائل أخرى منا.',
    'prefs.title': 'تفضيلات البريد الإلكتروني', 'prefs.intro': 'اختر ما تريد الاستمرار في تلقيه.', 'prefs.save': 'حفظ اختياراتي',
    'prefs.all': 'إلغاء اشتراكي من كل شيء', 'prefs.saved_title': 'تم الحفظ', 'prefs.saved': 'تم حفظ اختياراتك.',
    'prefs.saved2': 'شكرًا لك. ستصلك فقط الرسائل التي أبقيتها.', 'prefs.change': 'تغييرها مرة أخرى',
    'own.label': 'بياناتك:', 'own.download': 'تنزيل نسخة', 'own.delete': 'حذفها',
    'na.title': 'غير متاح', 'na.head': 'هذا غير متاح.', 'na.export': 'يرجى التواصل مع المرسل لطلب نسخة من بياناتك.', 'na.erase': 'يرجى التواصل مع المرسل لطلب حذف بياناتك.',
    'erase.title': 'حذف بياناتي', 'erase.ask': 'هل تريد حذف كل ما نحتفظ به عنك؟', 'erase.explain': 'سيؤدي هذا إلى إزالة بياناتك واشتراكاتك وسجل رسائلك. لا يمكن التراجع عن ذلك.',
    'erase.no': 'لا، رجوع', 'erase.yes': 'نعم، احذف بياناتي', 'erase.done_title': 'تم الحذف', 'erase.done': 'تم حذف بياناتك.', 'erase.done2': 'أضفنا عنوان بريدك إلى قائمة عدم المراسلة، لذا لن نتواصل معك مجددًا.',
    'notfound': 'غير موجود', 'link.unknown': 'الرابط غير معروف', 'email.gone': 'هذه الرسالة لم تعد متاحة', 'email.unpublished': 'هذه الرسالة غير منشورة',
    'form.first': 'الاسم الأول', 'form.email': 'البريد الإلكتروني', 'form.email_ph': 'بريدك الإلكتروني', 'form.subscribe': 'اشترك', 'form.choose': 'اختر…',
    'form.confirm_note': 'ستصلك رسالة للتأكيد.', 'form.fine': 'يمكنك إلغاء الاشتراك في أي وقت.', 'form.error': 'حدث خطأ ما. يرجى المحاولة مرة أخرى.',
    'archive.title': 'أرشيف الرسائل', 'archive.empty': 'لم يُنشر شيء بعد.', 'archive.rss': 'تغذية RSS', 'archive.nosubject': '(بلا عنوان)',
    'footer.link': 'إلغاء الاشتراك', 'footer.intro': 'تصلك هذه الرسالة لأنك اشتركت في قائمتنا.', 'footer.noreply': 'هذه رسالة آلية ولا تتم قراءة الردود عليها.',
    'footer.stop': 'للتوقف عن تلقي هذه الرسائل، ألغِ اشتراكك من هنا:', 'view.text': 'عرض هذه الرسالة في المتصفح',
  },
  ha: {
    'unsub.title': 'Fita daga jerin masu karɓa', 'unsub.ask': 'Kana so ka daina karɓar imel ɗinmu?', 'unsub.yes': 'Eh, cire ni',
    'unsub.done': 'An cire ka daga jerin.', 'unsub.done2': 'Ba za ka sake karɓar imel daga gare mu ba.',
    'prefs.title': 'Zaɓuɓɓukan imel ɗinka', 'prefs.intro': 'Zaɓi abin da kake so ka ci gaba da karɓa.', 'prefs.save': 'Ajiye zaɓuɓɓukana',
    'prefs.all': 'Cire ni daga komai', 'prefs.saved_title': 'An ajiye', 'prefs.saved': 'An ajiye zaɓuɓɓukanka.',
    'prefs.saved2': 'Na gode. Za ka karɓi imel ɗin da ka ajiye kawai.', 'prefs.change': 'Sake canza su',
    'own.label': 'Bayananka:', 'own.download': 'zazzage kwafi', 'own.delete': 'share su',
    'na.title': 'Babu shi', 'na.head': 'Wannan ba ya nan.', 'na.export': 'Da fatan za a tuntuɓi mai aikawa don neman kwafin bayananka.', 'na.erase': 'Da fatan za a tuntuɓi mai aikawa don neman a share bayananka.',
    'erase.title': 'Share bayanaina', 'erase.ask': 'Ka tabbata kana so a share duk abin da muke da shi game da kai?', 'erase.explain': 'Wannan zai cire bayananka, rajistarka da tarihin imel ɗinka. Ba za a iya mayar da shi ba.',
    'erase.no': 'A’a, koma baya', 'erase.yes': 'Eh, share bayanaina', 'erase.done_title': 'An share', 'erase.done': 'An share bayananka.', 'erase.done2': 'Mun saka adireshin imel ɗinka a jerin waɗanda ba za a aika wa ba, don haka ba za mu sake tuntuɓarka ba.',
    'notfound': 'Ba a samu ba', 'link.unknown': 'Ba a gane mahaɗin ba', 'email.gone': 'Wannan imel ɗin ba ya nan yanzu', 'email.unpublished': 'Ba a wallafa wannan imel ɗin ba',
    'form.first': 'Sunan farko', 'form.email': 'Adireshin imel', 'form.email_ph': 'Adireshin imel ɗinka', 'form.subscribe': 'Yi rajista', 'form.choose': 'Zaɓi…',
    'form.confirm_note': 'Za ka karɓi imel don tabbatarwa.', 'form.fine': 'Za ka iya fita a kowane lokaci.', 'form.error': 'Wani abu ya faru. Da fatan a sake gwadawa.',
    'archive.title': 'Taskar imel', 'archive.empty': 'Ba a wallafa komai ba tukuna.', 'archive.rss': 'RSS', 'archive.nosubject': '(babu take)',
    'footer.link': 'Fita daga jerin', 'footer.intro': 'Kana karɓar wannan imel ɗin ne saboda ka yi rajista a jerinmu.', 'footer.noreply': 'Wannan saƙo ne na kai-tsaye; ba a karanta amsoshi.',
    'footer.stop': 'Don daina karɓar waɗannan imel ɗin, fita a nan:', 'view.text': 'Duba wannan imel ɗin a burauzarka',
  },
  yo: {
    'unsub.title': 'Yọ orúkọ kúrò', 'unsub.ask': 'Ṣé o fẹ́ yọ orúkọ rẹ kúrò nínú àwọn ímeèlì wa?', 'unsub.yes': 'Bẹ́ẹ̀ ni, yọ mí kúrò',
    'unsub.done': 'A ti yọ orúkọ rẹ kúrò.', 'unsub.done2': 'O kò ní gba ímeèlì míràn lọ́dọ̀ wa mọ́.',
    'prefs.title': 'Àyànfẹ́ ímeèlì rẹ', 'prefs.intro': 'Yan èyí tí o fẹ́ máa tẹ̀síwájú láti gbà.', 'prefs.save': 'Fi àwọn yíyàn mi pamọ́',
    'prefs.all': 'Yọ mí kúrò nínú gbogbo rẹ̀', 'prefs.saved_title': 'A ti fipamọ́', 'prefs.saved': 'A ti fi àwọn yíyàn rẹ pamọ́.',
    'prefs.saved2': 'A dúpẹ́. Àwọn ímeèlì tí o yàn nìkan ni wàá máa gbà.', 'prefs.change': 'Yí wọn padà lẹ́ẹ̀kan sí i',
    'own.label': 'Àwọn dátà rẹ:', 'own.download': 'gba ẹ̀dà kan', 'own.delete': 'pa wọ́n rẹ́',
    'na.title': 'Kò sí', 'na.head': 'Èyí kò sí.', 'na.export': 'Jọ̀wọ́ kàn sí olùfiranṣẹ́ láti béèrè fún ẹ̀dà dátà rẹ.', 'na.erase': 'Jọ̀wọ́ kàn sí olùfiranṣẹ́ láti béèrè pé kí wọ́n pa dátà rẹ rẹ́.',
    'erase.title': 'Pa dátà mi rẹ́', 'erase.ask': 'Ṣé kí a pa gbogbo ohun tí a ní nípa rẹ rẹ́?', 'erase.explain': 'Èyí yóò yọ àlàyé rẹ, àwọn ìforúkọsílẹ̀ rẹ àti ìtàn ímeèlì rẹ kúrò. A kò lè dá a padà.',
    'erase.no': 'Rárá, padà sẹ́yìn', 'erase.yes': 'Bẹ́ẹ̀ ni, pa dátà mi rẹ́', 'erase.done_title': 'A ti parẹ́', 'erase.done': 'A ti pa dátà rẹ rẹ́.', 'erase.done2': 'A ti fi àdírẹ́sì ímeèlì rẹ sínú àtòkọ àwọn tí a kò ní kàn sí, nítorí náà a kò ní kàn sí ọ mọ́.',
    'notfound': 'A kò rí i', 'link.unknown': 'A kò mọ ọ̀nà àsopọ̀ yìí', 'email.gone': 'Ímeèlì yìí kò sí mọ́', 'email.unpublished': 'A kò tí ì tẹ ímeèlì yẹn jáde',
    'form.first': 'Orúkọ àkọ́kọ́', 'form.email': 'Àdírẹ́sì ímeèlì', 'form.email_ph': 'Àdírẹ́sì ímeèlì rẹ', 'form.subscribe': 'Forúkọ sílẹ̀', 'form.choose': 'Yan…',
    'form.confirm_note': 'Wàá gba ímeèlì kan láti jẹ́rìí sí i.', 'form.fine': 'O lè yọ orúkọ rẹ kúrò nígbàkúgbà.', 'form.error': 'Nǹkan kan ṣẹlẹ̀. Jọ̀wọ́ gbìyànjú lẹ́ẹ̀kan sí i.',
    'archive.title': 'Ibi ìpamọ́ ímeèlì', 'archive.empty': 'A kò tí ì tẹ ohunkóhun jáde.', 'archive.rss': 'RSS', 'archive.nosubject': '(kò ní àkọlé)',
    'footer.link': 'Yọ orúkọ kúrò', 'footer.intro': 'O ń gba ímeèlì yìí nítorí pé o forúkọ sílẹ̀ lórí àtòkọ wa.', 'footer.noreply': 'Ìfiránṣẹ́ àdánidá ni èyí; a kì í ka àwọn èsì.',
    'footer.stop': 'Láti dẹ́kun gbígba àwọn ímeèlì wọ̀nyí, yọ orúkọ rẹ kúrò níbí:', 'view.text': 'Wo ímeèlì yìí nínú ẹ̀rọ aṣàwákiri rẹ',
  },
  ig: {
    'unsub.title': 'Wepụ aha gị', 'unsub.ask': 'Ị chọrọ ịkwụsị inweta ozi ịntanetị anyị?', 'unsub.yes': 'Ee, wepụ m',
    'unsub.done': 'Ewepụla aha gị.', 'unsub.done2': 'Ị gaghị enwetakwa ozi ịntanetị n’aka anyị.',
    'prefs.title': 'Nhọrọ ozi ịntanetị gị', 'prefs.intro': 'Họrọ ihe ị chọrọ ịga n’ihu na-enweta.', 'prefs.save': 'Chekwaa nhọrọ m',
    'prefs.all': 'Wepụ m n’ihe niile', 'prefs.saved_title': 'Echekwara', 'prefs.saved': 'Echekwala nhọrọ gị.',
    'prefs.saved2': 'Daalụ. Ị ga-enweta naanị ozi ịntanetị ndị ị debere.', 'prefs.change': 'Gbanwee ha ọzọ',
    'own.label': 'Data gị:', 'own.download': 'budata otu mmeghari', 'own.delete': 'hichapụ ya',
    'na.title': 'Adịghị', 'na.head': 'Nke a adịghị.', 'na.export': 'Biko kpọtụrụ onye zipụrụ ya ka ọ nye gị otu mmeghari data gị.', 'na.erase': 'Biko kpọtụrụ onye zipụrụ ya ka e hichapụ data gị.',
    'erase.title': 'Hichapụ data m', 'erase.ask': 'Hichapụ ihe niile anyị nwere banyere gị?', 'erase.explain': 'Nke a ga-ewepụ nkọwa gị, ndebanye aha gị na akụkọ ozi ịntanetị gị. Enweghị ike ịmeghachi ya.',
    'erase.no': 'Mba, laghachi azụ', 'erase.yes': 'Ee, hichapụ data m', 'erase.done_title': 'Ehichapụla', 'erase.done': 'Ehichapụla data gị.', 'erase.done2': 'Etinyela adreesị ozi ịntanetị gị na ndepụta ndị anyị na-agaghị ezigara ozi, ya mere anyị agaghị akpọtụrụkwa gị.',
    'notfound': 'Achọtaghị ya', 'link.unknown': 'Amaghị njikọ a', 'email.gone': 'Ozi ịntanetị a adịkwaghị', 'email.unpublished': 'Edeghị ozi ịntanetị ahụ',
    'form.first': 'Aha mbụ', 'form.email': 'Adreesị ozi ịntanetị', 'form.email_ph': 'Adreesị ozi ịntanetị gị', 'form.subscribe': 'Debanye aha', 'form.choose': 'Họrọ…',
    'form.confirm_note': 'Ị ga-enweta ozi ịntanetị iji kwado ya.', 'form.fine': 'Ị nwere ike ịpụ n’oge ọ bụla.', 'form.error': 'Ihe gbagwojuru anya. Biko nwaa ọzọ.',
    'archive.title': 'Nchekwa ozi ịntanetị', 'archive.empty': 'Ewepụtabeghị ihe ọ bụla.', 'archive.rss': 'RSS', 'archive.nosubject': '(enweghị isiokwu)',
    'footer.link': 'Wepụ aha gị', 'footer.intro': 'Ị na-enweta ozi ịntanetị a n’ihi na ị debanyere aha na ndepụta anyị.', 'footer.noreply': 'Ọ bụ ozi akpaaka; anaghị agụ azịza.',
    'footer.stop': 'Iji kwụsị inweta ozi ịntanetị ndị a, wepụ aha gị ebe a:', 'view.text': 'Lee ozi ịntanetị a na brọọza gị',
  },
};

export const CATALOG_FOR_TESTS = CATALOG;   // the tests check every language has every word

/** Words in one language. A word missing from a translation falls back to English, never to nothing. */
export function t(lang, key, vars) {
  let s = (CATALOG[lang] && CATALOG[lang][key]) ?? EN[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(v);
  return s;
}
export const isLang = (c) => Object.prototype.hasOwnProperty.call(LANGS, c);
export const dirOf = (lang) => LANGS[lang]?.dir || 'ltr';

/** The best supported language in an Accept-Language header ("fr-CA,fr;q=0.9,en;q=0.5"), or '' when none is. */
export function fromHeader(header) {
  const wanted = String(header || '').split(',').map((p) => { const [tag, ...rest] = p.trim().split(';'); const q = Number((rest.join(';').match(/q=([\d.]+)/) || [])[1]); return { code: tag.trim().toLowerCase().split('-')[0], q: Number.isFinite(q) ? q : 1 }; })
    .filter((x) => x.code && x.q > 0).sort((a, b) => b.q - a.q);
  return wanted.find((x) => isLang(x.code))?.code || '';
}

/** The setting is "auto" (match each visitor) or a language code. */
export const languageSetting = () => { const v = getSetting('language'); return v === 'auto' || isLang(v) ? v : 'en'; };
export function saveLanguage(v) {
  const x = String(v || '').trim().toLowerCase();
  if (x !== 'auto' && !isLang(x)) throw Object.assign(new Error('Choose one of the listed languages, or "match the visitor’s browser".'), { status: 400 });
  setSetting('language', x);
  return x;
}
/** Which language a page shown to this visitor should use. */
export function pageLang(acceptLanguage) {
  const s = languageSetting();
  return s === 'auto' ? fromHeader(acceptLanguage) || 'en' : s;
}
/** Which language an email should use: the client's choice, or English when it is "auto" (an email has no browser to ask). */
export const emailLang = () => { const s = languageSetting(); return s === 'auto' ? 'en' : s; };
export const languageList = () => Object.entries(LANGS).map(([code, l]) => ({ code, name: l.name, draft: !!l.draft, rtl: l.dir === 'rtl' }));

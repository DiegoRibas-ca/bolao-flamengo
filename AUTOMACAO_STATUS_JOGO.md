# Automatização do status do jogo (Próximo → Ao vivo)

O app já inclui uma **sincronização no client**: quando **qualquer usuário logado** está com o app aberto, a cada atualização da lista de jogos (e com throttle de 2 minutos), jogos com status "próximo" cujo horário de início já passou são verificados e, quando possível, atualizados para "ao vivo" no Firestore. O horário de início do jogo é o cadastrado em **horário de Brasília (America/Sao_Paulo)**; a comparação usa o mesmo instante em UTC, então está alinhada ao fuso de Brasília. **Quem pode escrever:** nas regras atuais só o admin tem permissão de escrita em `games`, então a atualização de status só é aplicada quando quem dispara a checagem é admin. Se quiser que qualquer usuário aplique a mudança, use uma Cloud Function callable (opção 3).

Se quiser que o status mude **mesmo quando ninguém estiver com o app aberto**, use uma das opções abaixo.

---

## Opção 1 – Já implementada: sincronização no client

- **Como funciona:** Ao carregar a lista de jogos (e no máximo a cada 2 min), qualquer usuário logado dispara a checagem: jogos "próximo" cujo horário de início (em **Brasília**) já passou são atualizados para "ao vivo". A escrita no Firestore só é bem-sucedida para admin (regras atuais).
- **Horário:** O cadastro do jogo usa horário de Brasília (America/Sao_Paulo, UTC-3); a função compara instantes em UTC, alinhados a esse fuso.
- **Vantagem:** Nenhuma infra extra; funciona quando alguém (em especial um admin) tem o app aberto.
- **Limite:** O status só é gravado quando um admin tem o app aberto; não-admins disparam a checagem mas a escrita é negada pelas regras.

---

## Opção 2 – Cloud Function agendada (totalmente automático)

Recomendada se você tem (ou pode usar) o plano **Blaze** do Firebase.

1. No projeto: `firebase init functions` (escolha JavaScript ou TypeScript).
2. Crie uma função agendada que rode a cada 10–15 minutos:

```javascript
// functions/index.js
const functions = require('firebase-functions');
const admin = require('firebase-admin');
admin.initializeApp();

exports.syncGameStatusToLive = functions.pubsub
  .schedule('every 15 minutes')
  .onRun(async (context) => {
    const db = admin.firestore();
    const now = admin.firestore.Timestamp.now();
    const snapshot = await db.collection('games')
      .where('status', '==', 'upcoming')
      .get();
    const batch = db.batch();
    snapshot.docs.forEach((doc) => {
      const data = doc.data();
      const start = data.date?.toDate ? data.date.toDate() : new Date(data.date);
      if (start <= now.toDate()) {
        batch.update(doc.ref, { status: 'live' });
      }
    });
    await batch.commit();
    return null;
  });
```

3. Deploy: `firebase deploy --only functions`.

Assim o status é atualizado a cada 15 minutos mesmo sem ninguém com o app aberto.

---

## Opção 3 – Cloud Function callable (disparada pelo app)

Sem plano pago: você pode ter uma **callable** que faz a mesma lógica. O client chama essa função ao abrir o app (e opcionalmente a cada X minutos). Quem abre o app “dispara” a sincronia; a escrita no Firestore é feita pela função (com permissões de admin), então não depende de o usuário ser admin.

1. Criar a callable (em `functions/index.js`):

```javascript
exports.syncGameStatusToLive = functions.https.onCall(async (data, context) => {
  const db = admin.firestore();
  const now = admin.firestore.Timestamp.now();
  const snapshot = await db.collection('games')
    .where('status', '==', 'upcoming')
    .get();
  const batch = db.batch();
  snapshot.docs.forEach((doc) => {
    const data = doc.data();
    const start = data.date?.toDate ? data.date.toDate() : new Date(data.date);
    if (start <= now.toDate()) {
      batch.update(doc.ref, { status: 'live' });
    }
  });
  await batch.commit();
  return { updated: snapshot.size };
});
```

2. No client (ex.: no listener de jogos ou no `loadData`), chamar `httpsCallable(functions, 'syncGameStatusToLive')()` uma vez ao carregar e, se quiser, a cada 10 min com `setInterval`.

---

## Opção 4 – Cron externo (GitHub Actions, Vercel Cron, etc.)

Um job agendado (por exemplo, a cada 15 min) que:

- usa **Firebase Admin SDK** com uma conta de serviço, ou
- chama uma **HTTP Cloud Function** que faz a mesma lógica da Opção 2,

e atualiza os jogos "próximo" → "ao vivo". Assim você não depende do app aberto nem do agendador do Firebase (scheduled function), mas precisa configurar e proteger a conta de serviço ou o endpoint HTTP.

---

## Resumo

| Opção | Automático sem app aberto? | Custo / complexidade |
|-------|----------------------------|----------------------|
| 1 – Client (já no app) | Não (precisa de admin com app aberto) | Nenhum |
| 2 – Scheduled Function | Sim | Firebase Blaze |
| 3 – Callable | Não (alguém abre o app e dispara) | Free tier |
| 4 – Cron externo | Sim | Configurar cron + Admin SDK ou HTTP function |

O **status "finalizado"** continua sendo definido manualmente pelo admin (com o placar e os marcadores), o que é intencional.

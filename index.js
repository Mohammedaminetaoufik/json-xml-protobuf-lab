const fs = require('fs');
const convert = require('xml-js');
const protobuf = require('protobufjs');

// Charger le .proto
const root = protobuf.loadSync('employee.proto');
const EmployeeList = root.lookupType('Employees');

// 🧪 Données enrichies avec email, date d’embauche, etc.
const employees = [
  {
    id: 1,
    name: 'Ali',
    salary: 9000.0,
    email: 'ali@example.com',
    hire_date: '2022-03-15',
    active: true,
    skills: ['Java', 'Spring Boot']
  },
  {
    id: 2,
    name: 'Kamal',
    salary: 22000.5,
    email: 'kamal@company.org',
    hire_date: '2020-11-01',
    active: true,
    skills: ['React', 'TypeScript', 'GraphQL']
  },
  {
    id: 3,
    name: 'Amal',
    salary: 23000.75,
    email: 'amal.hr@company.org',
    hire_date: '2019-08-22',
    active: false,
    skills: ['HR', 'Recruiting', 'Communication']
  }
];

const jsonObject = { employee: employees };

// ✅ Sauvegarder référence pour comparaison après round-trip
const originalJson = JSON.parse(JSON.stringify(jsonObject)); // deep copy

// === 1. JSON (compact vs indenté) ===
console.log('🔍 Génération JSON...');
const jsonCompact = JSON.stringify(jsonObject);
const jsonPretty = JSON.stringify(jsonObject, null, 2);

fs.writeFileSync('data.compact.json', jsonCompact);
fs.writeFileSync('data.pretty.json', jsonPretty);

// === 2. XML ===
console.log('🔍 Génération XML...');
const xmlOptions = { compact: true, ignoreComment: true, spaces: 0 };
const xmlInner = convert.json2xml(jsonObject, xmlOptions);
const xmlData = `<root>\n${xmlInner}\n</root>`;
fs.writeFileSync('data.xml', xmlData);

// === 3. Protobuf ===
console.log('🔍 Encodage Protobuf...');
let errMsg = EmployeeList.verify(jsonObject);
if (errMsg) throw new Error('Protobuf validation failed: ' + errMsg);

const message = EmployeeList.create(jsonObject);
const buffer = EmployeeList.encode(message).finish();
fs.writeFileSync('data.pb', buffer);

// === 4. Benchmark + tailles + round-trip ===

function getFileSize(path) {
  return fs.statSync(path).size;
}

console.log('\n📊 Tailles des fichiers :');
console.table({
  'JSON (compact)': `${getFileSize('data.compact.json')} octets`,
  'JSON (pretty)': `${getFileSize('data.pretty.json')} octets`,
  'XML': `${getFileSize('data.xml')} octets`,
  'Protobuf (binaire)': `${getFileSize('data.pb')} octets`
});

// Round-trip Protobuf → JS
console.log('\n🔄 Vérification round-trip Protobuf...');
const decodedMsg = EmployeeList.decode(buffer);
const decodedObj = EmployeeList.toObject(decodedMsg, {
  longs: String,
  enums: String,
  bytes: String,
  defaults: true,
  arrays: true,
  objects: true
});

// Comparaison structurelle (sans dépendre de l’ordre ou de props internes)
const isEqual = JSON.stringify(decodedObj) === JSON.stringify(originalJson);
console.log('✅ Protobuf round-trip correct ?', isEqual ? 'OUI' : 'NON');
if (!isEqual) {
  console.warn('⚠️ Différence détectée :');
  console.log('Original :', JSON.stringify(originalJson, null, 2));
  console.log('Décodé   :', JSON.stringify(decodedObj, null, 2));
}

// ℹ️ Remarque : Protobuf peut omettre les champs `default` (ex: false, 0, ""). Ici, grâce à `defaults: true`, on les garde.

// === 5. Benchmark temps d’exécution ===
console.log('\n⏱️ Benchmark (moyenne sur 1000 itérations)');

function bench(name, fn, iterations = 1000) {
  const start = process.hrtime.bigint();
  for (let i = 0; i < iterations; i++) fn();
  const end = process.hrtime.bigint();
  const avgNs = (end - start) / BigInt(iterations);
  const avgMs = Number(avgNs) / 1_000_000;
  console.log(`${name.padEnd(20)} : ${avgMs.toFixed(3)} ms/itération`);
}

bench('JSON.stringify()', () => JSON.stringify(jsonObject));
bench('JSON.parse()', () => JSON.parse(jsonCompact));
bench('XML encode', () => convert.json2xml(jsonObject, xmlOptions));
bench('XML decode', () => JSON.parse(convert.xml2json(xmlData, { compact: true })));
bench('Protobuf encode', () => {
  const msg = EmployeeList.create(jsonObject);
  EmployeeList.encode(msg).finish();
});
bench('Protobuf decode', () => {
  const dec = EmployeeList.decode(buffer);
  EmployeeList.toObject(dec);
});

// === 6. Intégration gRPC (préparation) ===
console.log('\n🚀 Préparation gRPC (sans serveur)');

/*
Dans un vrai projet gRPC, on aurait :

1. .proto avec service :

service EmployeeService {
  rpc ListEmployees(Empty) returns (Employees);
  rpc SaveEmployee(Employee) returns (Employee);
}

2. Génération de code :
   npx grpc_tools_node_protoc \
     --js_out=import_style=commonjs,binary:./src \
     --grpc_out=grpc_js:./src \
     --plugin=protoc-gen-grpc=`which grpc_tools_node_protoc_plugin` \
     employee.proto

3. Utilisation côté serveur/client :
   - Le `buffer` que tu as généré est EXACTEMENT ce qui est envoyé sur le réseau.
   - gRPC utilise HTTP/2 + Protobuf binaire = efficacité max (taille + vitesse).
*/

console.log('💡 Le buffer Protobuf actuel (data.pb) est ce que gRPC enverrait sur le réseau.');
console.log('   → Taille réseau estimée =', buffer.length, 'octets (+ quelques headers HTTP/2).');
console.log('   → JSON équivalent sur le réseau =', jsonCompact.length, 'octets (sans compression).');
console.log('   → Gain théorique :', Math.round((1 - buffer.length / jsonCompact.length) * 100), '% en taille.');

// Bonus : simuler une requête gRPC "à la main"
console.log('\n🧪 Simulation d’une "réponse gRPC" binaire :');
const grpcResponseSimulated = Buffer.concat([
  Buffer.from([0, 0, 0, 0, buffer.length]), // gRPC header: compressed=0, length=...
  Buffer.from(buffer)
]);
fs.writeFileSync('grpc_response_sim.bin', grpcResponseSimulated);
console.log('   Fichier `grpc_response_sim.bin` généré (format binaire gRPC simplifié).');
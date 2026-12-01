/* =============================================================================
   LEGADO — js/main.js
   Versión 4 combinada: base V3 + sección "Protege" bilingüe
   Apache puro · Sin Node.js · Sin compiladores
   =============================================================================

   ÍNDICE DE SECCIONES
   ─────────────────────────────────────────────────────────
   CONFIG         — URL webhook n8n (CAMBIAR AQUÍ)
   i18n / LANG    — Diccionario ES/EN (editar textos aquí)
   PLANS          — Precios y características de planes
   STATE          — Variables de estado global
   HELPERS        — Utilidades (DOM, escape, markdown)
   LANGUAGE       — Cambio de idioma, applyLanguage()
   NAVIGATION     — Menú hamburguesa, scroll shadow
   REVEAL         — Animaciones scroll (IntersectionObserver)
   PLANS RENDER   — renderPlans()
   STEPS RENDER   — renderSteps()
   TESTIMONIALS   — renderTestimonials()
   CHATBOT        — openChat, sendChatMessage, etc.
   WIZARD         — Modal de compra 4 pasos
   TOAST          — showToast()
   ICONS          — SVG inline reutilizables
   INIT           — DOMContentLoaded
   ─────────────────────────────────────────────────────────── */

/* =============================================================================
   CONFIG
   ─────────────────────────────────────────────────────────────────────────────
   El chat de emergencia habla con el Worker (api.legadoholding.com/chat), que
   corre el agente Alma directamente (function calling sobre OpenAI en
   worker/src/alma.js). Alma ya no factura: identifica cobertura/aliado,
   consulta el catálogo de planes/servicios, y deriva por WhatsApp (urgencia)
   o registra un prospecto (consulta informativa). En dev apunta al wrangler
   local; en prod al subdominio api.
   ============================================================================= */
const CHAT_WEBHOOK_URL =
  (typeof window !== "undefined" && window.LEGADO_CONFIG?.CHAT_API_URL) ||
  "https://api.legadoholding.com/chat";

/* WhatsApp de la guardia 24/7 de LEGADO. La fuente de verdad es Previsión
   (`whatsapp_emergencia` de GET /servicios, editable por el administrador de la
   empresa). Este número fijo es solo el último recurso si ni el Worker ni
   Previsión responden. Mismo valor que DEFAULT_WHATSAPP_EMERGENCIA en
   worker/src/alma.js. */
const EMERGENCY_WHATSAPP_FALLBACK = "584246677030";

/* Lee el número vigente directo de Previsión (endpoint público con CORS, el
   mismo origen que el catálogo de planes). Nunca lanza. */
async function fetchEmergencyWhatsapp() {
  const url = PLANS_API_URL.replace(/\/planes\/?$/, "/servicios");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) return EMERGENCY_WHATSAPP_FALLBACK;
    const d = await r.json();
    const digits = String((d && d.whatsapp_emergencia) || "").replace(/[^\d]/g, "");
    return digits || EMERGENCY_WHATSAPP_FALLBACK;
  } catch (_) {
    return EMERGENCY_WHATSAPP_FALLBACK;
  } finally {
    clearTimeout(timer);
  }
}
const CHAT_TIMEOUT_MS = 75000;
/* Peor caso del Worker: /compras con un reintento (~2 × 20 s) más el reintento
   sin atribución. Con 30 s el navegador cortaba antes que el Worker y mostraba
   error aunque la compra sí se hubiera creado. */
const WIZARD_TIMEOUT_MS = 50000;

/* Turnstile (anti-bots del checkout). En localhost se usa la clave de prueba
   de Cloudflare (siempre pasa); el Worker local no tiene TURNSTILE_SECRET y no
   verifica. Vacío en LEGADO_CONFIG = desactivado. */
const TURNSTILE_SITEKEY = (() => {
  const cfg = typeof window !== "undefined" && window.LEGADO_CONFIG;
  if (cfg && typeof cfg.TURNSTILE_SITEKEY === "string") return cfg.TURNSTILE_SITEKEY;
  const h = typeof location !== "undefined" ? location.hostname : "";
  return h === "localhost" || h === "127.0.0.1"
    ? "1x00000000000000000000AA"
    : "0x4AAAAAAGIgfIe3QUWSazB6";
})();

const WIZARD_WEBHOOK_URL =
  (typeof window !== "undefined" && window.LEGADO_CONFIG?.WIZARD_WEBHOOK_URL) ||
  "https://api.legadoholding.com";

/* Catálogo de planes — API pública de Prevision-Funeraria, directo desde el
   navegador (sin token, CORS abierto para legadoholding.com). */
const PLANS_API_URL =
  (typeof window !== "undefined" && window.LEGADO_CONFIG?.PLANS_API_URL) ||
  "https://app.previsionfuneraria.com/api/public/t/lh/planes";

/* Catálogo de parentescos — exige token server-to-server, pasa por nuestro
   Worker (worker/src/index.js → GET /wizard/parentescos). Se usa para poblar
   el <select> de familiares del wizard y sus reglas de edad/cédula. */
const PARENTESCOS_API_URL =
  (typeof window !== "undefined" && window.LEGADO_CONFIG?.PARENTESCOS_API_URL) ||
  "https://api.legadoholding.com/wizard/parentescos";

/* =============================================================================
   ATRIBUCIÓN DE VENDEDOR / CANAL — la lógica vive en js/attribution.js (se
   carga antes que este archivo). Aquí solo se arranca y se lee.
   ============================================================================= */
const VENDEDOR_LOOKUP_URL = WIZARD_WEBHOOK_URL.replace(/\/+$/, "") + "/wizard/vendedor";

function getAttribution() {
  try {
    return (window.LegadoAttribution && window.LegadoAttribution.get()) || {};
  } catch (_) {
    return {};
  }
}

try {
  window.LegadoAttribution &&
    window.LegadoAttribution.init({ lookupUrl: VENDEDOR_LOOKUP_URL }).catch(() => {});
} catch (_) {
  /* la atribución nunca debe romper el sitio */
}

/* =============================================================================
   i18n / LANG — Diccionario bilingüe ES / EN
   ─────────────────────────────────────────────────────────────────────────────
   Formato: clave: ["texto en español", "english text"]

   ▶ Para agregar una clave nueva:
     1. Añade una línea aquí: mi_clave: ["Texto ES", "Text EN"]
     2. Agrega data-i18n="mi_clave" al elemento HTML correspondiente

   ▶ Para cambiar un texto existente: edita directamente el string en el array
   ============================================================================= */
const LANG = {
  /* ── Navegación ────────────────────────────────────────────────────────── */
  nav_inicio: ["Inicio", "Home"],
  nav_planes: ["Planes", "Plans"],
  nav_como: ["Cómo funciona", "How it works"],
  nav_contacto: ["Contacto", "Contact"],
  nav_portal: ["Portal Clientes", "Client Portal"],
  nav_cta: ["PROTEGE TU LEGADO", "PROTECT YOUR LEGACY"],

  /* ── Hero (sobre fondo de foto de los abuelos) ─────────────────────────── */
  hero_eyebrow: [
    "Previsión funeraria para venezolanos en USA",
    "Funeral pre-planning for Venezuelans in the USA",
  ],
  hero_title1: ["Sabemos lo que significa", "We know what it means"],
  hero_title2: ["no poder estar presente", "not being able to be there"],
  hero_sub1: [
    "Si eres venezolano y dejaste familia en tu país, este espacio es para ti. Contrata hoy tu plan de previsión funeraria directamente, sin intermediarios, sin tasas confusas, sin variaciones en el precio. Domicilia tu pago en USA en tu tarjeta de crédito.",
    "If you're Venezuelan and left family behind, this space is for you. Enroll today in your funeral pre-planning plan directly, no middlemen, no confusing fees, no price changes. Charge to your US credit card.",
  ],
  hero_tagline: [
    '"Uniendo familias, honrando vidas, preservando memorias"',
    '"Uniting families, honoring lives, preserving memories"',
  ],
  hero_cta: ["PROTEGE TU LEGADO AQUÍ", "PROTECT YOUR LEGACY HERE"],
  badge1: ["Sin intermediarios", "No middlemen"],
  badge2: ["Pago en USA con tarjeta", "Pay in USA by card"],
  badge3: ["Sin variaciones de precio", "No price changes"],

  /* ── Trust bar ─────────────────────────────────────────────────────────── */
  trust1: ["Respaldo de Funeraria del Zulia", "Backed by Funeraria del Zulia"],
  trust2: ["80+ años de trayectoria", "80+ years of experience"],
  trust3: ["Pago en USA con tarjeta de crédito", "Pay in USA with credit card"],
  trust4: ["Precio fijo, sin variaciones", "Fixed price, no variations"],

  /* ── Sección "Protege a tu familia" (versión raíz) ─────────────────────── */
  protege_h2: [
    "Protege a tu familia en Venezuela aunque estés lejos",
    "Protect your family in Venezuela even from far away",
  ],
  protege_p1: [
    "Sabemos lo que significa no poder estar presente en los momentos más difíciles para la familia que dejaste en Venezuela: DUELE DOBLE, porque duele la pérdida y duele la distancia.",
    "We know what it means not to be present in the most difficult moments for the family you left in Venezuela: IT HURTS DOUBLE, because you feel the loss and the distance.",
  ],
  protege_p2: [
    "Legado Holding es un grupo de empresas con trayectoria comprobada en servicios funerarios en Venezuela, más de 80 años de experiencia, que nace para atender a la comunidad venezolana en Estados Unidos.",
    "Legado Holding is a group of companies with proven experience in funeral services in Venezuela — over 80 years of experience — created to serve the Venezuelan community in the United States.",
  ],
  protege_p3: [
    "Nos ocupamos de la atención personalizada a familiares que quedaron en nuestro territorio nacional. Contrata desde tu teléfono móvil, directamente, con la tranquilidad que tú necesitas.",
    "We take care of personalized attention for family members who remained in our country. Enroll from your mobile phone, directly, with the peace of mind you need.",
  ],
  protege_link: ["Ver nuestros planes", "See our plans"],

  /* ── Planes ────────────────────────────────────────────────────────────── */
  plans_title1: [
    "Con LEGADO, la tranquilidad en los momentos",
    "With LEGADO, peace of mind in the most",
  ],
  plans_title2: [
    "más difíciles toma otra dimensión",
    "difficult moments takes on a new dimension",
  ],
  plans_sub: [
    "Total, confiable y al alcance de todos. Titular y hasta 6 familiares, edad máxima 65 años.",
    "Total, reliable, and within everyone's reach. Account holder and up to 6 family members, max age 65.",
  ],
  region_zulia:   ["Región Zulia", "Zulia Region"],
  region_ven:     ["Toda Venezuela", "All Venezuela"],
  region_selecto: ["Toda Venezuela — Grupo Selecto", "All Venezuela — Select Group"],
  plan_recommended: ["RECOMENDADO", "RECOMMENDED"],
  plan_mo: ["/mes", "/mo"],
  plan_yr: ["/año", "/yr"],
  plan_or: ["o", "or"],
  plan_buy: ["Comprar", "Buy Now"],
  plan_contact_advisor: ["Hablar con un asesor", "Talk to an advisor"],
  plan_details: ["Saber más", "Learn more"],
  plan_details_title: ["Detalles del plan", "Plan details"],
  plan_details_empty: [
    "No hay información adicional disponible para este plan.",
    "No additional information available for this plan.",
  ],

  /* Nombres de planes */
  "plan_esencial-zulia_name": ["Plan Esencial Zulia", "Essential Zulia Plan"],
  "plan_vanguardia-zulia_name": [
    "Plan Vanguardia Zulia",
    "Vanguard Zulia Plan",
  ],
  "plan_esencial-selecto_name": [
    "Plan Esencial Grupo Selecto",
    "Essential Select Group Plan",
  ],
  "plan_vanguardia-selecto_name": [
    "Plan Vanguardia Grupo Selecto",
    "Vanguard Select Group Plan",
  ],

  /* ── Cómo funciona ─────────────────────────────────────────────────────── */
  how_title: ["Cómo funciona", "How it works"],
  how_sub: [
    "Contratación 100% digital en solo 4 pasos",
    "100% digital enrollment in just 4 steps",
  ],
  step_word: ["PASO", "STEP"],
  step1_title: ["Elige tu plan", "Choose your plan"],
  step1_desc: [
    "Selecciona la cobertura que mejor se adapte a tu familia.",
    "Select the coverage that best fits your family.",
  ],
  step2_title: ["Completa tus datos", "Complete your info"],
  step2_desc: [
    "Ingresa los datos del comprador y de las personas a cubrir.",
    "Enter buyer and covered persons information.",
  ],
  step3_title: ["Acepta y paga", "Accept & pay"],
  step3_desc: [
    "Revisa el contrato, acepta términos y realiza tu pago con tarjeta.",
    "Review the contract, accept terms, and pay by card.",
  ],
  step4_title: ["Tu familia protegida", "Your family protected"],
  step4_desc: [
    "Recibe confirmación y accede a tu portal de cliente.",
    "Receive confirmation and access your client portal.",
  ],

  /* ── Storytelling ──────────────────────────────────────────────────────── */
  story_eyebrow: ["Nuestra historia", "Our story"],
  story_title: [
    "La distancia no debería impedir cuidar a quienes más amas",
    "Distance shouldn't prevent you from caring for those you love most",
  ],
  story_p1: [
    "En nuestras empresas, nuestra misión es escuchar cada planteamiento de los clientes. Cada paso que damos viene de propuestas de familias que hemos atendido durante casi 85 años y que hoy viven en USA, al igual que tú.",
    "In our companies, our mission is to listen to every concern our clients raise. Every step we take comes from proposals by families we've served for nearly 85 years who now live in the USA, just like you.",
  ],
  story_p2: [
    "Es por eso que hemos creado el GRUPO SELECTO: para dar respuesta a los cambios en la prestación de servicios funerarios que nuestros clientes han pedido. Ahora puedes optar por una bóveda en parcelas en cementerio privado — una innovación en toda Venezuela, disponible primero para nuestros clientes en USA.",
    "That's why we created the SELECT GROUP: to respond to changes in funeral service delivery that our clients have requested. You can now choose a vault in private cemetery parcels — an innovation across all of Venezuela, available first to our US clients.",
  ],
  story_quote: [
    '"Uniendo familias, honrando vidas, preservando memorias"',
    '"Uniting families, honoring lives, preserving memories"',
  ],

  /* ── Testimonios ───────────────────────────────────────────────────────── */
  test_title1: ["Familias que ya", "Families who already"],
  test_title2: ["protegen su legado", "protect their legacy"],
  test1_text: [
    "Desde que contraté Legado, duermo tranquila. Sé que si algo pasa con mi mamá en Maracaibo, todo estará cubierto.",
    "Since I hired Legado, I sleep peacefully. I know if something happens to my mom in Maracaibo, everything will be covered.",
  ],
  test2_text: [
    "Cuando mi padre falleció, Legado se encargó de todo. Yo estaba aquí sin poder viajar, pero sabía que mi familia estaba acompañada.",
    "When my father passed, Legado took care of everything. I was here unable to travel, but I knew my family was supported.",
  ],
  test3_text: [
    "El proceso fue súper fácil. Configuré todo desde mi teléfono sin complicaciones. Ahora mis abuelos están protegidos.",
    "The process was super easy. I set everything up from my phone without any hassle. Now my grandparents are protected.",
  ],

  /* ── Contacto ──────────────────────────────────────────────────────────── */
  contact_title1: ["¿Tienes preguntas?", "Have questions?"],
  contact_title2: ["Estamos aquí", "We're here"],
  contact_sub: [
    "Nuestro equipo te acompaña en cada paso.",
    "Our team walks with you every step.",
  ],
  contact_phone: ["Teléfono", "Phone"],
  contact_office: ["Oficina", "Office"],
  contact_coverage: ["Cobertura", "Coverage"],
  contact_all_vzla: ["Toda Venezuela", "All Venezuela"],

  /* ── CTA final ─────────────────────────────────────────────────────────── */
  cta_title: [
    "Esta innovación es simple: tú decides cómo despedirte",
    "This innovation is simple: you decide how to say goodbye",
  ],
  cta_sub: [
    "Sin cambios en tu cuota mensual. Solo haz click en el plan que más te convenga, paga la cuota inicial única, y amplía tus servicios siendo tú quien decide. Titular + 6 familiares hasta 65 años.",
    "No changes to your monthly fee. Just click on the plan that suits you best, pay the one-time initial fee, and expand your services — you decide. Account holder + 6 family members up to age 65.",
  ],
  cta_call: ["Llámanos", "Call us"],

  /* ── Footer ────────────────────────────────────────────────────────────── */
  footer_tagline: [
    "Uniendo familias, honrando vidas, preservando memorias.",
    "Uniting families, honoring lives, preserving memories.",
  ],
  footer_follow: ["Síguenos", "Follow us"],
  footer_terms: ["Términos y condiciones", "Terms & conditions"],
  footer_privacy: ["Política de privacidad", "Privacy policy"],
  footer_support: ["Soporte", "Support"],
  footer_rights: ["Todos los derechos reservados.", "All rights reserved."],
  footer_help: [
    "¿Tienes dificultad para usar este sitio? Te ayudamos a completar tu compra:",
    "Having trouble using this site? We can help you complete your purchase:",
  ],
  footer_address: [
    "Legado Holding · 2470 S Dairy Ashford Rd # 1013, Houston, TX 77077, EE. UU.",
    "Legado Holding · 2470 S Dairy Ashford Rd # 1013, Houston, TX 77077, USA",
  ],

  /* ── Banner de cookies ─────────────────────────────────────────────────── */
  cookie_text: [
    "Usamos cookies para analítica (Google Analytics) y así mejorar tu experiencia. No son necesarias para usar el sitio.",
    "We use cookies for analytics (Google Analytics) to improve your experience. They are not necessary to use the site.",
  ],
  cookie_link: ["Ver política de privacidad", "View privacy policy"],
  cookie_accept: ["Aceptar", "Accept"],
  cookie_reject: ["Rechazar", "Reject"],

  /* ── Emergencia ────────────────────────────────────────────────────────── */
  emergency: ["EMERGENCIA", "EMERGENCY"],

  /* ── Chatbot ───────────────────────────────────────────────────────────── */
  /* El bot siempre debe presentarse como "Alma" (docs/GUIA_INTERACCION_BOT_LEGADO.md).
     El saludo NO debe presuponer duelo/fallecimiento — eso lo clasifica Alma
     misma en el primer turno real (FASE 0 en worker/src/alma.js); esta burbuja
     estática solo debe ofrecer ayuda sin asumir la necesidad de la persona. */
  chat_title: ["Alma — Asistente LEGADO", "Alma — LEGADO Assistant"],
  chat_emergency: ["Alma — Asistencia inmediata", "Alma — Immediate assistance"],
  chat_greeting: [
    "¡Hola! Soy Alma, el asistente de LEGADO. ¿En qué puedo ayudarte con tu plan?",
    "Hi! I'm Alma, LEGADO's assistant. How can I help you with your plan?",
  ],
  chat_greeting_emergency: [
    "Hola, soy Alma, tu asistente de LEGADO. Estoy aquí para orientarte y acompañarte, estés donde estés. Cuéntame qué está pasando y vemos juntos cómo ayudarte.",
    "Hi, I'm Alma, your LEGADO assistant. I'm here to guide and support you, wherever you are. Tell me what's going on and we'll figure out how to help, together.",
  ],
  chat_placeholder: ["Escribe tu pregunta...", "Type your question..."],
  chat_ph_emergency: [
    "Escribe aquí tu situación...",
    "Describe your situation...",
  ],
  chat_error: [
    "Lo siento, no pude conectarme. Por favor intenta de nuevo.",
    "Sorry, I couldn't connect. Please try again.",
  ],
  chat_error_emergency: [
    "Lo siento, hubo un error de conexión. Por favor intenta de nuevo o llámanos directamente.",
    "Sorry, there was a connection error. Please try again or call us directly.",
  ],

  /* ── Wizard ────────────────────────────────────────────────────────────── */
  wiz_title: ["Compra tu plan", "Buy your plan"],
  wiz_step_data: ["Datos", "Info"],
  wiz_step_family: ["Familia", "Family"],
  wiz_step_plan: ["Plan", "Plan"],
  wiz_step_payment: ["Pago", "Payment"],
  wiz_step_summary: ["Resumen", "Summary"],
  wiz_back: ["Atrás", "Back"],
  wiz_next: ["Siguiente", "Next"],
  wiz_confirm: ["Confirmar y Pagar", "Confirm & Pay"],
  wiz_fname: ["Nombre", "First name"],
  wiz_lname: ["Apellido", "Last name"],
  wiz_cedula: ["Cédula", "ID Number"],
  wiz_phone: ["Teléfono", "Phone"],
  wiz_birth: ["Fecha de nacimiento", "Date of birth"],
  wiz_age_err: [
    "La edad máxima permitida para este plan es 65 años (padres hasta 80 años en Plan Vanguardia Zulia)",
    "Maximum allowed age for this plan is 65 years (parents up to 80 in Vanguard Zulia Plan)",
  ],
  wiz_family_hint: [
    "Agrega los familiares que deseas cubrir (máximo 6)",
    "Add family members to cover (max 6)",
  ],
  wiz_member: ["Familiar", "Family member"],
  wiz_relation: ["Parentesco", "Relationship"],
  wiz_age_err_short: ["Máximo 65 años", "Max 65 years"],
  wiz_add_family: ["Agregar familiar", "Add family member"],
  wiz_select_payment: [
    "Selecciona tu forma de pago",
    "Select your payment method",
  ],
  wiz_select_billing: ["Selecciona tu modalidad de pago", "Select your billing mode"],
  wiz_monthly_title: ["Suscripción mensual", "Monthly subscription"],
  wiz_monthly_sub: ["Suscripción mensual", "Monthly subscription"],
  wiz_annual_title: ["Pago anual", "Annual payment"],
  wiz_annual_sub: ["¡Ahorra 2 meses!", "Save 2 months!"],
  wiz_choose_billing: [
    "Elige mensual o anual para continuar.",
    "Choose monthly or annual to continue.",
  ],
  wiz_initial_once: ["Cuota inicial (cobro único)", "Initial fee (one-time)"],
  wiz_sum_recurring_mo: ["Cuota mensual", "Monthly fee"],
  wiz_sum_recurring_yr: ["Cuota anual", "Annual fee"],
  wiz_sum_first_charge: ["Primer cobro (hoy)", "First charge (today)"],
  wiz_sum_note_mo: [
    "Luego se cobra la cuota mensual cada mes hasta que canceles.",
    "After that, the monthly fee is charged every month until you cancel.",
  ],
  wiz_sum_note_yr: [
    "Luego se cobra la cuota anual cada año hasta que canceles.",
    "After that, the annual fee is charged every year until you cancel.",
  ],
  wiz_change: ["Cambiar", "Change"],
  wiz_yr: ["/año", "/yr"],
  wiz_summary_title: ["Resumen de compra", "Purchase summary"],
  wiz_sum_billing: ["Modalidad", "Billing mode"],
  wiz_sum_method: ["Método de pago", "Payment method"],
  wiz_sum_plan: ["Plan", "Plan"],
  wiz_sum_payment: ["Pago", "Payment"],
  wiz_sum_buyer: ["Comprador", "Buyer"],
  wiz_sum_members: ["Familiares", "Family members"],
  wiz_step_residence: ["Residencia", "Residence"],
  wiz_res_loading: ["Cargando estados…", "Loading states…"],
  wiz_res_label: ["¿En qué estado vives?", "Which state do you live in?"],
  wiz_res_choose: ["Selecciona…", "Select…"],
  wiz_res_other: ["Otro estado / fuera de EE. UU.", "Other state / outside the U.S."],
  wiz_res_abroad: ["Fuera de EE. UU.", "Outside the U.S."],
  wiz_res_country: ["¿En qué país vives?", "Which country do you live in?"],
  wiz_res_only_in: ["Por ahora solo vendemos en línea en:", "For now we only sell online in:"],
  wiz_res_rejected: [
    "Por ahora no podemos vender este plan en línea en tu estado de residencia.",
    "For now we can't sell this plan online in your state of residence.",
  ],
  wiz_lead_title: ["Te contactamos", "We'll contact you"],
  wiz_lead_intro: [
    "Déjanos tus datos y un asesor te contactará para ayudarte.",
    "Leave your details and an advisor will contact you to help.",
  ],
  wiz_lead_consent: [
    "Acepto que un asesor de Legado me contacte por teléfono o correo sobre este plan.",
    "I agree that a Legado advisor may contact me by phone or email about this plan.",
  ],
  wiz_lead_send: ["Quiero que me contacten", "Contact me"],
  wiz_lead_sending: ["Enviando…", "Sending…"],
  wiz_lead_sent: [
    "¡Listo! Recibimos tus datos. Un asesor te contactará pronto.",
    "Done! We received your details. An advisor will contact you soon.",
  ],
  wiz_lead_error: [
    "No pudimos registrar tus datos. Intenta de nuevo en unos minutos.",
    "We couldn't save your details. Please try again in a few minutes.",
  ],
  wiz_optional: ["opcional", "optional"],
  wiz_fl_refund: [
    "Si vives en Florida, puedes cancelar dentro de los 30 días siguientes a la compra y te devolvemos todo lo que pagaste.",
    "If you live in Florida, you can cancel within 30 days of purchase and we will refund everything you paid.",
  ],
  wiz_sum_residence: ["Residencia", "Residence"],
  wiz_terms_loading: ["Cargando los términos del plan…", "Loading the plan terms…"],
  wiz_terms_title: ["Términos y condiciones", "Terms and conditions"],
  wiz_terms_version: ["Versión", "Version"],
  wiz_terms_since: ["vigente desde", "effective"],
  wiz_terms_chk: [
    "He leído y acepto los términos y condiciones",
    "I have read and accept the terms and conditions",
  ],
  wiz_terms_chk_site: [
    'He leído y acepto los <a href="terminos-condiciones.html" target="_blank" rel="noopener">términos y condiciones</a> y la <a href="politica-privacidad.html" target="_blank" rel="noopener">política de privacidad</a>',
    'I have read and accept the <a href="terminos-condiciones.html" target="_blank" rel="noopener">terms and conditions</a> and the <a href="politica-privacidad.html" target="_blank" rel="noopener">privacy policy</a>',
  ],
  a11y_skip: ["Saltar al contenido", "Skip to content"],
  a11y_close: ["Cerrar", "Close"],
  a11y_close_chat: ["Cerrar chat", "Close chat"],
  a11y_send: ["Enviar mensaje", "Send message"],
  a11y_chat_input: ["Escribe tu mensaje para Alma", "Type your message to Alma"],
  a11y_chat_log: ["Conversación con Alma", "Conversation with Alma"],
  a11y_steps: ["Pasos de la compra", "Purchase steps"],
  a11y_statement: ["Accesibilidad", "Accessibility"],
  wiz_consents_title: ["Autorizaciones (opcionales)", "Permissions (optional)"],
  wiz_consents_hint: [
    "Marca solo lo que aceptes. Ninguna es condición para comprar y puedes cambiarlas cuando quieras.",
    "Check only what you agree to. None is a condition of purchase and you can change them at any time.",
  ],
  wiz_terms_open: ["Abrir los términos en una ventana nueva", "Open the terms in a new window"],
  wiz_privacy_open: ["Política de privacidad", "Privacy policy"],
  wiz_terms_changed: [
    "Los términos del plan se actualizaron. Revísalos y acéptalos de nuevo para continuar.",
    "The plan terms were updated. Please review and accept them again to continue.",
  ],

  /* ── Toast ─────────────────────────────────────────────────────────────── */
  toast_confirm: [
    "¡Solicitud enviada! Nos pondremos en contacto pronto.",
    "Request submitted! We'll get in touch soon.",
  ],

};

/* =============================================================================
   PLANS — precios y características
   ─────────────────────────────────────────────────────────────────────────────
   ▶ Para cambiar precios: edita monthly/annual/mo_save en PLANS
   ▶ Para cambiar features por plan: edita PLAN_FEATURES
   ▶ Para añadir un plan: agrega una entrada en PLANS, PLAN_FEATURES,
     LANG (el nombre), y PLAN_GROUPS
   ============================================================================= */
let PLANS = {
  /* Precios de respaldo — se sobreescriben con datos de la API al cargar */
  "esencial-zulia": {
    monthly: "$9,47",
    annual: "$94,7",
    mo_save: "$19",
    maxAge: 65,
  },
  "vanguardia-zulia": {
    monthly: "$14,7",
    annual: "$147",
    mo_save: "$29,4",
    maxAge: 80,
  },
  "esencial-selecto": {
    monthly: "$9,47",
    annual: "$94,7",
    mo_save: "$19",
    initial: "$35",
    maxAge: 65,
  },
  "vanguardia-selecto": {
    monthly: "$14,7",
    annual: "$147",
    mo_save: "$29,4",
    initial: "$55",
    maxAge: 65,
  },
};

/* Nota Planes Selecto: pagan una cuota inicial + mensualidad igual al plan base */

const PLAN_FEATURES = {
  "esencial-zulia": {
    es: [
      "Ataúd incluido",
      "Traslado lugar fallecimiento → funeraria → cementerio",
      "Tanatopraxia básica (conservación del cuerpo)",
      "Sala velatoria 24h o equipo a domicilio — Funeraria del Zulia",
      "Carroza fúnebre al cementerio",
      "Servicio de cafetería en funeraria",
      "Asesoría gratuita en trámites administrativos",
      "Cremación en Crematorio del Zulia",
      "6 miembros de tu familia en el Zulia (máx. 65 años)",
    ],
    en: [
      "Casket included",
      "Transfer from place of death → funeral home → cemetery",
      "Basic thanatopraxia (body preservation)",
      "24h wake room or home service — Funeraria del Zulia",
      "Hearse to cemetery",
      "Catering service at funeral home",
      "Free administrative assistance",
      "Cremation at Crematorio del Zulia",
      "6 family members in Zulia region (max. age 65)",
    ],
  },
  "vanguardia-zulia": {
    es: [
      "Todo lo incluido en Plan Esencial Zulia",
      "Servicio funerario completo en Funeraria del Zulia",
      "Oficios religiosos",
      "Un arreglo de flores naturales",
      "Cremación O bóveda aérea O gastos de inhumación en cementerio",
      "6 miembros de tu familia (padres hasta 80 años)",
      "Asesoría gratuita en trámites administrativos",
    ],
    en: [
      "Everything in Essential Zulia Plan",
      "Complete funeral service at Funeraria del Zulia",
      "Religious services",
      "One natural flower arrangement",
      "Cremation OR aerial vault OR cemetery burial expenses",
      "6 family members (parents up to age 80)",
      "Free administrative assistance",
    ],
  },
  "esencial-selecto": {
    es: [
      "Cobertura extendida a TODA VENEZUELA",
      "Traslado entre estados incluido",
      "Tú eliges todos los componentes del servicio en la funeraria aliada",
      "Sala velatoria, arreglos florales y corona adicional a tu elección",
      "Ataúd sin limitantes según tu elección",
      "Sin cobros extra por sobrepeso o extracción de marcapasos",
      "Cremación incluida",
      "Titular + 6 familiares hasta 65 años en toda Venezuela",
    ],
    en: [
      "Coverage extended to ALL VENEZUELA",
      "Inter-state transfer included",
      "You choose all service components at the allied funeral home",
      "Wake room, floral arrangements and extra wreath of your choice",
      "Casket without restrictions per your choice",
      "No extra charges for overweight or pacemaker removal",
      "Cremation included",
      "Account holder + 6 family members up to age 65, all Venezuela",
    ],
  },
  "vanguardia-selecto": {
    es: [
      "El plan más amplio — EXCLUSIVO EN TODA VENEZUELA",
      "Cobertura extendida a TODA VENEZUELA + traslado entre estados",
      "Tú eliges: cremación O bóveda en cementerio privado",
      "Todos los componentes del funeral a tu elección",
      "Sin cobros extra por sobrepeso — Crematorio del Zulia",
      "No hay cobros extras por extracción de marcapasos",
      "Titular + 6 familiares hasta 65 años",
      "Innovación exclusiva: bóveda en parcelas cementerio privado",
    ],
    en: [
      "Most comprehensive plan — EXCLUSIVE IN ALL VENEZUELA",
      "Coverage across ALL VENEZUELA + inter-state transfer",
      "You choose: cremation OR vault in private cemetery",
      "All funeral components of your choice",
      "No extra charges for overweight — Crematorio del Zulia",
      "No extra charges for pacemaker removal",
      "Account holder + 6 family members up to age 65",
      "Exclusive innovation: vault in private cemetery parcels",
    ],
  },
};

let PLAN_GROUPS = [
  { region_key: "region_zulia", plans: ["esencial-zulia", "vanguardia-zulia"] },
  {
    region_key: "region_selecto",
    plans: ["esencial-selecto", "vanguardia-selecto"],
  },
];

let HIGHLIGHTED = new Set(["vanguardia-zulia", "vanguardia-selecto"]);

/* Descripción corta debajo del nombre del plan (aparece en tarjeta) */
const PLAN_SUBTITLE = {
  "esencial-zulia": {
    es: "Funeral + cremación · Funeraria del Zulia · Regional Zulia",
    en: "Funeral + cremation · Funeraria del Zulia · Zulia Region",
  },
  "vanguardia-zulia": {
    es: "Lo mejor de nuestros planes · Padres hasta 80 años · Funeraria del Zulia",
    en: "Best of our plans · Parents up to 80 years · Funeraria del Zulia",
  },
  "esencial-selecto": {
    es: "Todo Venezuela · Tú eliges los componentes · Cremación incluida",
    en: "All Venezuela · You choose the components · Cremation included",
  },
  "vanguardia-selecto": {
    es: "El más completo · Exclusivo Venezuela · Tú eliges: cremación o bóveda privada",
    en: "Most comprehensive · Exclusive Venezuela · You choose: cremation or private vault",
  },
};

/* =============================================================================
   PLANES — carga dinámica desde la API pública de Prevision-Funeraria
   (ver loadPlansFromAPI). Solo actualiza precios de los slugs migrados hoy
   (WIZARD_ENABLED_SLUGS); PLAN_GROUPS/HIGHLIGHTED se quedan estáticos.
   ============================================================================= */

function formatPrice(num) {
  const n = Math.round(num * 100) / 100;
  const s = n.toFixed(2).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  return "$" + s.replace(".", ",");
}

/* Planes con checkout digital (wizard) vía la API pública de Prevision-Funeraria.

   Los "Selecto" cobran además una cuota inicial única (cuota_inicial_centavos en
   /planes). Prevision-Funeraria arma el Stripe Checkout con la cuota inicial como
   un line_item sin `recurring` (va solo a la primera factura) + la suscripción
   recurrente — verificado en vivo 2026-08-26 con un pago end-to-end (contrato #8,
   primera factura $44,47 = $9,47 + $35, luego $9,47/mes). El wizard lee
   cuota_inicial_centavos y la muestra en pago/resumen (isSelecto = plan.initial).

   Para apagar de nuevo (si Previsión rompe /compras): SELECTO_CHECKOUT_ENABLED =
   false + subir el ?v= de main.js. Con el flag apagado el CTA de Selecto vuelve
   a #contacto. */
const SELECTO_CHECKOUT_ENABLED = true;
const SELECTO_SLUGS = ["esencial-selecto", "vanguardia-selecto"];
const WIZARD_ENABLED_SLUGS = new Set([
  "esencial-zulia",
  "vanguardia-zulia",
  ...(SELECTO_CHECKOUT_ENABLED ? SELECTO_SLUGS : []),
]);

async function loadPlansFromAPI() {
  try {
    const resp = await fetch(PLANS_API_URL);
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    const raw = await resp.json();
    const items = Array.isArray(raw) ? raw : (raw.items || []);

    const newPlans = {};
    items.forEach((p) => {
      /* Refrescamos los datos de TODO plan que ya conocemos (precio, cuota
         inicial, edad máx) aunque su checkout esté apagado — así las tarjetas
         muestran valores reales. El botón "Comprar" vs "Hablar con un asesor"
         lo decide aparte WIZARD_ENABLED_SLUGS + plan.id en renderPlans. */
      if (!PLANS[p.slug]) return;
      const monthlyCents = Number(p.precio_mensual_centavos);
      const annualCents  = Number(p.precio_anual_centavos);
      const monthlyPrice = Number.isFinite(monthlyCents) ? monthlyCents / 100 : null;
      const annualPrice  = Number.isFinite(annualCents)  ? annualCents  / 100 : null;
      const tarifas = Array.isArray(p.tarifas) ? p.tarifas : [];
      const maxAge = tarifas.length
        ? Math.max(...tarifas.map((t) => Number(t.edad_max) || 0))
        : 65;

      const initialCents = Number(p.cuota_inicial_centavos);
      const hasInitial = Number.isFinite(initialCents) && initialCents > 0;

      newPlans[p.slug] = {
        id:          p.id,
        monthly:     monthlyPrice !== null ? formatPrice(monthlyPrice) : null,
        annual:      annualPrice  !== null ? formatPrice(annualPrice)  : null,
        mo_save:     monthlyPrice !== null ? formatPrice(monthlyPrice * 2) : null,
        maxAge:      maxAge || 65,
        notes:       (p.descripcion_detallada || p.descripcion || "").trim(),
        /* Centavos crudos de GET /planes para el resumen del wizard
           (js/wizard-pricing.js). Solo se muestran, nunca se envían. */
        monthlyCents: monthlyPrice !== null ? monthlyCents : null,
        annualCents:  annualPrice  !== null ? annualCents  : null,
        initialCents: hasInitial ? initialCents : null,
      };
      /* Cuota inicial única (planes Selecto). Solo se setea `initial` si la API
         la trae > 0 — es lo que activa la vista de "cuota inicial" en las
         tarjetas y el wizard (isSelecto = plan.initial !== undefined). */
      if (hasInitial) {
        newPlans[p.slug].initial = formatPrice(initialCents / 100);
        newPlans[p.slug].initialConcept =
          (p.cuota_inicial_concepto || "").trim() || null;
      }
    });

    if (Object.keys(newPlans).length === 0) return;

    /* Merge: pisa con datos de la API todo plan conocido que ella devuelva;
       los que no vengan quedan con su dato de respaldo. */
    Object.keys(PLANS).forEach((slug) => {
      if (newPlans[slug]) {
        PLANS[slug] = newPlans[slug];
      } else {
        console.warn(`Plan "${slug}" no devuelto por la API de Prevision-Funeraria — usando datos de respaldo.`);
      }
    });

    renderPlans();
    console.log("Planes actualizados desde Prevision-Funeraria ✓", Object.keys(newPlans));
  } catch (e) {
    console.warn("Plan API no disponible, usando datos de respaldo:", e.message);
  }
}

/* =============================================================================
   STATE — variables de estado global
   ============================================================================= */
/* Clave localStorage compartida con terminos-condiciones.html y
   politica-privacidad.html para que esas páginas abran en el mismo idioma
   que el usuario tenía elegido en el landing. */
const LANG_STORAGE_KEY = "legado_lang";
let currentLang = "es";
let chatMode = "wizard"; // "wizard" | "emergency"
let chatMessages = [];
let chatLoading = false;
let chatSessionId = null;
let wizardOpen = false;
let wizardSubmitted = false;
let wizardStep = 0;
/* Pasos del wizard. S_RES (¿dónde vives?) va primero: con un estado donde no
   se vende en línea no se llega a precios ni al pago (brief de Previsión
   2026-11-26 §4.1). */
const S_RES = 0, S_DATA = 1, S_FAM = 2, S_PAY = 3, S_SUM = 4;
let wizardSelectedPlan = null;
let wizardPaymentType = null; // "monthly" | "annual" | null (sin elegir)
let wizardAcceptedTerms = false;
let wizardBuyer = {
  name: "",
  lastName: "",
  cedula: "",
  phone: "",
  email: "",
  birthDate: "",
  zip: "",
};
let wizardFamily = [];
let wizardParentescos = [];
/* true si el último intento de cargar parentescos falló (se muestra aviso con
   botón de reintento en el paso "Familia" en vez de un selector vacío). */
let wizardParentescosError = false;
/* Código de asesor del paso 0 (respaldo del enlace ?ref=). estado:
   "" (vacío) | "short" | "checking" | "valido" | "invalido" | "error" (no se
   pudo verificar: se envía igual). locked = vino por enlace y ya está validado
   (first-touch: el comprador no lo reemplaza). */
let wizardAsesor = { code: "", estado: "", nombre: null, locked: false };
let wizardAsesorTimer = null;
/* Residencia (paso S_RES). wizardResidencias = respuesta de GET /residencias
   de Previsión ({ restringe, pais, estados:[{codigo,nombre}] }); los estados
   HABILITADOS siempre vienen de la API, nunca escritos acá. choice: código
   USPS | "__other__" (estado no habilitado → prospecto) | "__abroad__". */
let wizardResidencias = null;
let wizardResidence = { choice: "", country: "" };
let wizardResidenceNotice = "";
let wizardLead = { name: "", lastName: "", phone: "", email: "", consent: false, status: "" };
/* Términos del plan (GET /condiciones?plan_id=N). vigente = null → el plan no
   tiene términos publicados en Previsión y no se manda condicionesVersionId. */
let wizardCondiciones = { status: "idle", vigente: null };
let wizardSummaryNotice = "";
/* Consentimientos OPCIONALES del titular (GET /consentimientos de Previsión,
   editables en su panel): una casilla sin marcar por tipo, ninguna es
   condición de compra. Se mandan todos (marcados o no) y Previsión los
   registra en la ficha del titular al confirmarse la compra. null = sin
   catálogo (no se muestra nada ni se manda el campo). */
let wizardConsentTypes = null;
let wizardConsents = {};
let revealObserver = null;

/* =============================================================================
   HELPERS
   ============================================================================= */
const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

function generateSessionId() {
  return (
    "sess_" + Math.random().toString(36).slice(2) + Date.now().toString(36)
  );
}

function escapeHTML(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function simpleMarkdown(text) {
  return escapeHTML(text)
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.*?)\*/g, "<em>$1</em>")
    .replace(/`(.*?)`/g, "<code>$1</code>")
    .replace(/\n/g, "<br>");
}

function checkIcon() {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
}

/* Traduce una clave al idioma actual */
function t(key) {
  const pair = LANG[key];
  if (!pair) {
    console.warn("i18n missing key:", key);
    return key;
  }
  return currentLang === "es" ? pair[0] : pair[1];
}

/* =============================================================================
   LANGUAGE — cambio de idioma y aplicación de traducciones
   ============================================================================= */
function applyLanguage() {
  /* Traduce todos los elementos con data-i18n */
  $$("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    const txt = t(key);
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      el.placeholder = txt;
    } else {
      el.textContent = txt;
    }
  });

  /* aria-label traducibles (botones de solo ícono, regiones). */
  $$("[data-i18n-aria]").forEach((el) => {
    el.setAttribute("aria-label", t(el.getAttribute("data-i18n-aria")));
  });
  document.documentElement.lang = currentLang;

  /* Actualiza el botón de idioma */
  $$("[data-i18n-lang]").forEach((el) => {
    el.textContent = currentLang === "es" ? "EN" : "ES";
  });

  /* Re-renderiza secciones dinámicas */
  renderPlans();
  renderSteps();
  renderTestimonials();
  renderWizardFamilyStep();
}

function toggleLang() {
  currentLang = currentLang === "es" ? "en" : "es";
  document.documentElement.lang = currentLang;
  try {
    localStorage.setItem(LANG_STORAGE_KEY, currentLang);
  } catch (e) {
    /* Storage bloqueado (modo privado, etc.) — no es crítico */
  }
  applyLanguage();
  if (wizardOpen) renderWizardContent();

  /* Actualiza saludo del chat si está abierto y el usuario todavía no
     escribió nada (chatMessages solo tiene el saludo inicial). */
  const overlay = $("#chatbot-overlay");
  const onlyGreeting =
    chatMessages.length === 1 && chatMessages[0].role === "assistant";
  if (overlay && !overlay.classList.contains("hidden") && onlyGreeting) {
    const greeting =
      chatMode === "emergency" ? t("chat_greeting_emergency") : t("chat_greeting");
    chatMessages[0].content = greeting;
    const greetBubble = $("#chat-messages .chat-greeting .chat-bubble");
    if (greetBubble) greetBubble.textContent = greeting;
  }
}

/* =============================================================================
   COOKIE CONSENT — bloquea Google Analytics hasta que el usuario decida.
   Guarda la decisión en localStorage bajo "legado_cookie_consent".
   ============================================================================= */
function initCookieConsent() {
  const KEY = "legado_cookie_consent";
  const banner = $("#cookie-consent-banner");
  if (!banner) return;

  const stored = localStorage.getItem(KEY);
  if (stored === "accepted") {
    if (typeof loadGoogleAnalytics === "function") loadGoogleAnalytics();
    return;
  }
  if (stored === "rejected") return;

  banner.classList.remove("hidden");

  $("#cookie-accept-btn")?.addEventListener("click", () => {
    localStorage.setItem(KEY, "accepted");
    banner.classList.add("hidden");
    if (typeof loadGoogleAnalytics === "function") loadGoogleAnalytics();
  });
  $("#cookie-reject-btn")?.addEventListener("click", () => {
    localStorage.setItem(KEY, "rejected");
    banner.classList.add("hidden");
  });
}

/* =============================================================================
   NAVIGATION
   ============================================================================= */
function initNav() {
  const toggle = $("#nav-mobile-toggle");
  const mobileMenu = $("#nav-mobile-menu");
  const nav = $("#main-nav");

  toggle?.addEventListener("click", () => {
    mobileMenu.classList.toggle("open");
    const icon = toggle.querySelector("svg");
    if (mobileMenu.classList.contains("open")) {
      icon.innerHTML = `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>`;
    } else {
      icon.innerHTML = `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16"/>`;
    }
  });

  $$(".mobile-nav-link").forEach((a) =>
    a.addEventListener("click", () => mobileMenu.classList.remove("open")),
  );

  window.addEventListener(
    "scroll",
    () => {
      nav.classList.toggle("scrolled", window.scrollY > 20);
    },
    { passive: true },
  );
}

/* =============================================================================
   REVEAL — animaciones por scroll
   ============================================================================= */
function initReveal() {
  revealObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add("visible");
          revealObserver.unobserve(e.target);
        }
      });
    },
    { threshold: 0.12 },
  );

  $$(".reveal").forEach((el) => revealObserver.observe(el));
}

/* Re-observa elementos .reveal añadidos dinámicamente */
function reObserveReveals() {
  $$(".reveal:not(.visible)").forEach((el) => revealObserver?.observe(el));
}

/* =============================================================================
   PLANS RENDER
   ============================================================================= */
function renderPlans() {
  const container = $("#plans-container");
  if (!container) return;
  container.innerHTML = "";

  PLAN_GROUPS.forEach((group) => {
    const groupDiv = document.createElement("div");
    groupDiv.className = "plans-group";

    const label = document.createElement("div");
    label.className = "plans-region-label reveal";
    label.textContent = t(group.region_key);
    groupDiv.appendChild(label);

    const grid = document.createElement("div");
    grid.className = "plans-grid";

    group.plans.forEach((planId, i) => {
      const plan = PLANS[planId];
      const featuresEntry = PLAN_FEATURES[planId] || { es: [], en: [] };
      const features = featuresEntry[currentLang] || [];
      const name = t(`plan_${planId}_name`);
      const subtitle = (PLAN_SUBTITLE[planId] || {})[currentLang] || "";
      const highlighted = HIGHLIGHTED.has(planId);
      const isSelecto = plan.initial !== undefined;

      /* Pricing display */
      let priceHTML = "";
      let subPriceHTML = "";
      if (isSelecto) {
        /* Suscripción disponible: mensual tiene prioridad; si no hay, usar anual */
        const recurringAmt   = plan.monthly ?? plan.annual;
        const recurringLabel = plan.monthly ? t("plan_mo") : t("plan_yr");

        priceHTML = recurringAmt
          ? `<div class="plan-price-monthly">${recurringAmt}<span>${recurringLabel}</span></div>`
          : "";

        /* Cuota inicial: obligatoria, independiente del tipo de suscripción */
        subPriceHTML = `<p class="plan-price-annual plan-price-initial">
          ${currentLang === "es" ? "Cuota inicial obligatoria" : "Mandatory initial fee"}:
          <strong>${plan.initial}</strong>
        </p>`;
      } else {
        priceHTML    = plan.monthly
          ? `<div class="plan-price-monthly">${plan.monthly}<span>${t("plan_mo")}</span></div>`
          : (plan.annual ? `<div class="plan-price-monthly">${plan.annual}<span>${t("plan_yr")}</span></div>` : "");
        subPriceHTML = plan.monthly && plan.annual
          ? `<p class="plan-price-annual">${currentLang === "es" ? "Oferta lanzamiento" : "Launch offer"}: <strong>${plan.annual}${t("plan_yr")}</strong></p>`
          : "";
      }

      const card = document.createElement("div");
      card.className = `plan-card${highlighted ? " highlighted" : ""} reveal reveal-delay-${i + 1}`;
      card.innerHTML = `
        ${
          highlighted
            ? `<div class="plan-badge">
          <svg fill="currentColor" viewBox="0 0 20 20" width="12" height="12">
            <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"/>
          </svg>${t("plan_recommended")}</div>`
            : ""
        }
        <h4 class="plan-name">${name}</h4>
        <p class="plan-subtitle">${subtitle}</p>
        ${priceHTML}
        ${subPriceHTML}
        <ul class="plan-features">
          ${features.map((f) => `<li>${checkIcon()}${f}</li>`).join("")}
        </ul>
        ${
          WIZARD_ENABLED_SLUGS.has(planId) && plan.id
            ? `<button class="btn-gold plan-btn-primary" data-plan="${planId}">${t("plan_buy")}</button>`
            : `<a class="btn-gold plan-btn-primary" href="#contacto">${t("plan_contact_advisor")}</a>`
        }
        <button class="plan-btn-secondary" data-plan-details="${planId}">${t("plan_details")}</button>
      `;
      grid.appendChild(card);
    });

    groupDiv.appendChild(grid);
    container.appendChild(groupDiv);
  });

  reObserveReveals();
}

/* =============================================================================
   STEPS RENDER
   ============================================================================= */
const STEP_ICONS = [
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>`,
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>`,
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z"/></svg>`,
];

function renderSteps() {
  const container = $("#steps-container");
  if (!container) return;
  container.innerHTML = "";
  ["step1", "step2", "step3", "step4"].forEach((s, i) => {
    const div = document.createElement("div");
    div.className = `step-item reveal reveal-delay-${i + 1}`;
    div.innerHTML = `
      <div class="step-icon">${STEP_ICONS[i]}</div>
      <div class="step-number">${t("step_word")} ${i + 1}</div>
      <h4 class="step-title">${t(`${s}_title`)}</h4>
      <p class="step-desc">${t(`${s}_desc`)}</p>
    `;
    container.appendChild(div);
  });
}

/* =============================================================================
   TESTIMONIALS RENDER
   ─────────────────────────────────────────────────────────────────────────────
   ▶ Para agregar/cambiar testimonios: edita el array tests y
     las claves test1_text, test2_text, test3_text en LANG
   ============================================================================= */
function renderTestimonials() {
  const container = $("#testimonials-container");
  if (!container) return;
  const tests = [
    { key: "test1_text", name: "María G.", loc: "Miami, FL" },
    { key: "test2_text", name: "Carlos R.", loc: "Houston, TX" },
    { key: "test3_text", name: "Ana P.", loc: "New York, NY" },
  ];
  container.innerHTML = tests
    .map(
      (td, i) => `
    <div class="testimonial-card reveal reveal-delay-${i + 1}">
      <div class="testimonial-quote-icon">
        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M14.017 21v-7.391c0-5.704 3.731-9.57 8.983-10.609l.995 2.151c-2.432.917-3.995 3.638-3.995 5.849h4v10h-9.983zm-14.017 0v-7.391c0-5.704 3.748-9.57 9-10.609l.996 2.151c-2.433.917-3.996 3.638-3.996 5.849h3.983v10h-9.983z"/></svg>
      </div>
      <p class="testimonial-text">"${t(td.key)}"</p>
      <p class="testimonial-name">${td.name}</p>
      <p class="testimonial-location">${td.loc}</p>
    </div>
  `,
    )
    .join("");
}

/* =============================================================================
   CHATBOT
   ============================================================================= */
function openChat(mode) {
  chatMode = mode;
  chatSessionId = generateSessionId();

  const overlay = $("#chatbot-overlay");
  if (overlay.classList.contains("hidden")) lastFocusBeforeDialog = document.activeElement;
  overlay.classList.remove("hidden");
  $("#chat-header").className =
    `chat-header ${mode === "emergency" ? "emergency" : "normal"}`;
  $("#chat-title").textContent =
    mode === "emergency" ? t("chat_emergency") : t("chat_title");
  /* Ícono de marca (círculos concéntricos de LEGADO) en vez de un ícono de
     chat/alerta genérico — Alma es siempre Alma, en ambos modos. */
  $("#chat-header-icon").innerHTML = almaIconHTML();
  $("#chat-input").placeholder =
    mode === "emergency" ? t("chat_ph_emergency") : t("chat_placeholder");
  $("#chat-send-btn").className =
    `chat-send-btn ${mode === "emergency" ? "emergency" : "normal"}`;

  const greeting = mode === "emergency" ? t("chat_greeting_emergency") : t("chat_greeting");
  /* El saludo va también a chatMessages (no solo al DOM): es lo que arma
     `history` en sendChatMessage(). Sin esto, Alma no sabe que ya se
     presentó y se vuelve a presentar en su primera respuesta real. */
  chatMessages = [{ role: "assistant", content: greeting }];

  $("#chat-messages").innerHTML = `
    <div class="chat-bubble-wrap bot chat-greeting">
      <div class="chat-bubble bot${mode === "emergency" ? " emergency" : ""}">
        ${greeting}
      </div>
    </div>`;

  setTimeout(() => $("#chat-input").focus(), 300);
}

function closeChat() {
  $("#chatbot-overlay").classList.add("hidden");
  restoreFocus();
}

/* Alma 2 (modo emergencia) emite HTML con cards. Para los mensajes normales
   se mantiene el render markdown. Usamos DOMPurify (Cure53) porque el contenido
   del agente puede incluir fragmentos del prompt del usuario y un sanitizador
   por regex no es seguro contra payloads XSS sofisticados (mutation XSS,
   namespaces SVG/MathML, parser confusion). DOMPurify usa el parser nativo
   del browser y un whitelist estricto.

   Si DOMPurify no cargó (CDN caído, JS deshabilitado en vendor), caemos a
   escapeHTML para no romper la página — sin sanitizar significa NO inyectar
   HTML, solo texto plano. */
function sanitizeAgentHTML(html) {
  const s = String(html);
  if (typeof window.DOMPurify === "undefined") {
    console.warn("DOMPurify no disponible — usando escape fallback");
    return escapeHTML(s);
  }
  return window.DOMPurify.sanitize(s, {
    /* Whitelist conservador para las cards de Alma. Si el bot empieza a
       emitir tags adicionales legítimos, agregarlos aquí explícitamente. */
    ALLOWED_TAGS: [
      "p", "br", "strong", "em", "b", "i", "u", "span", "div",
      "ul", "ol", "li", "a", "h1", "h2", "h3", "h4", "h5", "h6",
      "blockquote", "code", "pre", "hr",
    ],
    ALLOWED_ATTR: ["href", "target", "rel", "class"],
    /* Cualquier link debe abrir en pestaña nueva con noopener para evitar
       tabnabbing. Los links a tel:/mailto:/https: pasan; el resto no. */
    ALLOWED_URI_REGEXP: /^(?:(?:https?|tel|mailto):|\/|#)/i,
    ADD_ATTR: ["target"],
  });
}

function appendChatBubble(role, content) {
  const msgs = $("#chat-messages");
  const wrap = document.createElement("div");
  wrap.className = `chat-bubble-wrap ${role === "user" ? "user" : "bot"}`;
  const bubble = document.createElement("div");
  bubble.className = `chat-bubble ${role === "user" ? "user" : "bot"}${chatMode === "emergency" && role === "assistant" ? " emergency" : ""}`;
  if (role === "user") {
    bubble.innerHTML = escapeHTML(content);
  } else if (chatMode === "emergency") {
    bubble.innerHTML = sanitizeAgentHTML(content);
  } else {
    bubble.innerHTML = simpleMarkdown(content);
  }
  wrap.appendChild(bubble);
  msgs.appendChild(wrap);
  msgs.scrollTop = msgs.scrollHeight;
}

/* Botón de contacto con el aliado tras el handoff de Alma — Alma ya no
   factura (ver worker/src/alma.js), solo conecta a la familia con el aliado
   funerario de su ciudad por WhatsApp. */
function appendHandoffButton(partnerName, partnerPhone) {
  if (!partnerPhone) return;
  const msgs = $("#chat-messages");
  const wrap = document.createElement("div");
  wrap.className = "chat-bubble-wrap bot";
  const digits = String(partnerPhone).replace(/[^\d]/g, "");
  const label = currentLang === "es" ? "Contactar por WhatsApp" : "Contact via WhatsApp";
  wrap.innerHTML = `
    <a class="chat-pay-btn" href="https://wa.me/${digits}" target="_blank" rel="noopener">
      <span>${label}</span>
      <small>${partnerName ? escapeHTML(String(partnerName)) + " · " : ""}${escapeHTML(String(partnerPhone))}</small>
    </a>`;
  msgs.appendChild(wrap);
  msgs.scrollTop = msgs.scrollHeight;
}

/* Botón de WhatsApp para urgencias sin aliado por ciudad (o sin fallecimiento
   confirmado) — Alma recolectó nombre+necesidad y arma el mensaje pre-llenado
   en el backend (worker/src/alma.js: handoff_whatsapp). */
function appendWhatsAppHandoffButton(phone, text) {
  if (!phone) return;
  const msgs = $("#chat-messages");
  const wrap = document.createElement("div");
  wrap.className = "chat-bubble-wrap bot";
  const url = `https://api.whatsapp.com/send?phone=${encodeURIComponent(phone)}${
    text ? `&text=${encodeURIComponent(text)}` : ""
  }`;
  const label = currentLang === "es" ? "Continuar por WhatsApp" : "Continue on WhatsApp";
  wrap.innerHTML = `
    <a class="chat-pay-btn" href="${url}" target="_blank" rel="noopener">
      <span>${label}</span>
    </a>`;
  msgs.appendChild(wrap);
  msgs.scrollTop = msgs.scrollHeight;
}

function showTypingIndicator() {
  const msgs = $("#chat-messages");
  const wrap = document.createElement("div");
  wrap.className = "chat-bubble-wrap bot";
  wrap.id = "typing-indicator";
  wrap.innerHTML = `<div class="chat-bubble bot"><span class="sr-only">${currentLang === "es" ? "Alma está escribiendo…" : "Alma is typing…"}</span><div class="chat-typing" aria-hidden="true"><span></span><span></span><span></span></div></div>`;
  msgs.appendChild(wrap);
  msgs.scrollTop = msgs.scrollHeight;
}

function removeTypingIndicator() {
  $("#typing-indicator")?.remove();
}

async function sendChatMessage() {
  const input = $("#chat-input");
  const text = input.value.trim();
  if (!text || chatLoading) return;

  input.value = "";
  chatLoading = true;
  updateChatUI();
  chatMessages.push({ role: "user", content: text });
  appendChatBubble("user", text);
  showTypingIndicator();

  try {
    /* history: turnos previos en formato {role, content}. El turno del usuario
       actual NO va aquí (recién se hizo push) — va en `message`. Es la memoria
       de Alma (el Worker ya no guarda conversaciones): últimos 40 turnos. */
    const history = chatMessages.slice(-41, -1);
    /* Número de este mensaje en la conversación, para el tope de mensajes por
       conversación que configura Previsión (el historial viaja recortado). */
    const turn = chatMessages.filter((m) => m.role === "user").length;
    /* El Worker corta cada turno a los ~60 s (TURN_BUDGET_MS en alma.js);
       este tope solo cubre que el Worker mismo no responda. */
    const ctrl = new AbortController();
    const chatTimer = setTimeout(() => ctrl.abort(), CHAT_TIMEOUT_MS);
    const resp = await fetch(CHAT_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: ctrl.signal,
      body: JSON.stringify({
        sessionId:   chatSessionId,
        message:     text,
        mode:        chatMode,
        lang:        currentLang,
        history,
        turn,
        attribution: getAttribution(),
      }),
    }).finally(() => clearTimeout(chatTimer));
    removeTypingIndicator();
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok && !data.output) {
      throw new Error(data.error || "HTTP " + resp.status);
    }
    const reply =
      data?.output ||
      data?.response ||
      data?.message ||
      t(chatMode === "emergency" ? "chat_error_emergency" : "chat_error");
    chatMessages.push({ role: "assistant", content: reply });
    appendChatBubble("assistant", reply);

    /* Si Alma identificó al aliado de la ciudad, mostramos un botón directo
       de WhatsApp para que la familia coordine con ellos — Alma ya no cotiza
       ni factura (ver worker/src/alma.js). */
    if (data.handoff && data.partnerPhone) {
      appendHandoffButton(data.partnerName, data.partnerPhone);
    }
    if (data.waHandoffPhone) {
      appendWhatsAppHandoffButton(data.waHandoffPhone, data.waHandoffText);
    }
  } catch (e) {
    console.error("Chat error:", e);
    removeTypingIndicator();
    const err = t(
      chatMode === "emergency" ? "chat_error_emergency" : "chat_error",
    );
    chatMessages.push({ role: "assistant", content: err });
    appendChatBubble("assistant", err);
    /* Ni siquiera el Worker respondió: igual le damos a la familia el
       WhatsApp de la guardia 24/7 — nunca un callejón sin salida. */
    appendWhatsAppHandoffButton(
      await fetchEmergencyWhatsapp(),
      currentLang === "es"
        ? "Hola, el chat de la página no me respondió y necesito ayuda."
        : "Hi, the website chat didn't respond and I need help.",
    );
  } finally {
    chatLoading = false;
    updateChatUI();
    $("#chat-input").focus();
  }
}

function updateChatUI() {
  const input = $("#chat-input");
  const sendBtn = $("#chat-send-btn");
  if (input) input.disabled = chatLoading;
  if (sendBtn) sendBtn.disabled = chatLoading || !input?.value.trim();
}

function initChat() {
  const input = $("#chat-input");
  const sendBtn = $("#chat-send-btn");
  sendBtn?.addEventListener("click", sendChatMessage);
  input?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendChatMessage();
    }
  });
  input?.addEventListener("input", () => {
    if (sendBtn) sendBtn.disabled = !input.value.trim() || chatLoading;
  });
  $("#chat-close-btn")?.addEventListener("click", closeChat);
  $("#emergency-btn")?.addEventListener("click", () => openChat("emergency"));
}

/* =============================================================================
   WIZARD — modal de compra — 4 PASOS
   Lanzado desde los botones "Comprar" de cada tarjeta de plan.

   Paso 0: Datos del titular
   Paso 1: Familiares a afiliar
   Paso 2: Forma de pago
   Paso 3: Resumen + Contrato + Acepto
   ============================================================================= */

function openWizard(planId) {
  wizardOpen = true;
  wizardSubmitted = false;
  wizardStep = 0;
  wizardSelectedPlan = planId;
  /* Sin preselección: el comprador tiene que elegir la frecuencia en el paso
     "Pago" (antes venía "mensual" marcado y nadie la elegía de verdad). */
  wizardPaymentType = null;
  wizardAcceptedTerms = false;
  wizardBuyer = {
    name: "",
    lastName: "",
    cedula: "",
    phone: "",
    email: "",
    birthDate: "",
    zip: "",
  };
  wizardFamily = [];
  wizardResidence = { choice: "", country: "" };
  wizardResidenceNotice = "";
  wizardSummaryNotice = "";
  wizardConsents = {};
  wizardLead = { name: "", lastName: "", phone: "", email: "", consent: false, status: "" };
  initWizardAsesor();
  if (!lastFocusBeforeDialog) lastFocusBeforeDialog = document.activeElement;
  $("#wizard-overlay").classList.remove("hidden");
  renderWizardContent();
  announceWizardStep();
  loadParentescos();
  loadResidencias();
  loadCondiciones();
  loadConsentimientos();
}

async function loadConsentimientos() {
  if (wizardConsentTypes) return;
  try {
    const resp = await fetch(PF_PUBLIC_BASE + "/consentimientos");
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    const d = await resp.json();
    wizardConsentTypes = (Array.isArray(d && d.items) ? d.items : [])
      .filter((c) => c && typeof c.clave === "string" && c.nombre)
      .slice(0, 20);
  } catch (e) {
    console.warn("Consentimientos no disponibles:", e.message);
    wizardConsentTypes = null;
  }
  if (wizardOpen && wizardStep === S_DATA) { renderWizardStep(); updateWizardFooter(); }
}

/* Texto de cada consentimiento: el de Previsión (español). En inglés se usa
   una traducción local de las claves conocidas; si no hay, el de Previsión. */
const CONSENT_EN = {
  comercial_correo: ["Marketing communications by email", "Offers, news and promotions by email."],
  comercial_whatsapp: [
    "Marketing communications by WhatsApp, SMS and calls",
    "Offers, news and promotions by WhatsApp, SMS and calls, including automated ones. Not a condition of purchase. Message and data rates may apply. Reply STOP to stop receiving them.",
  ],
  compartir_aliados: [
    "Share my data with partners",
    "Allow the company to share my contact details with its partners (service providers) to offer me benefits.",
  ],
};
function consentText(c) {
  const en = currentLang === "en" && CONSENT_EN[c.clave];
  return en ? { nombre: en[0], descripcion: en[1] } : { nombre: c.nombre, descripcion: c.descripcion || "" };
}

function wizardConsentsHTML() {
  if (!wizardConsentTypes || !wizardConsentTypes.length) return "";
  const rows = wizardConsentTypes.map((c, i) => {
    const tx = consentText(c);
    const id = `wf-consent-${i}`;
    return `
      <label class="checkbox-row" for="${id}">
        <input type="checkbox" id="${id}" data-consent="${escapeHTML(c.clave)}" ${wizardConsents[c.clave] ? "checked" : ""}${tx.descripcion ? ` aria-describedby="${id}-help"` : ""}>
        <span class="text">${escapeHTML(tx.nombre)}</span>
      </label>
      ${tx.descripcion ? `<p id="${id}-help" class="form-hint" style="margin:0.1rem 0 0.6rem">${escapeHTML(tx.descripcion)}</p>` : ""}`;
  }).join("");
  return `
    <fieldset class="form-row" style="border:0;padding:0;margin:0">
      <legend class="form-label">${t("wiz_consents_title")}</legend>
      <p class="form-hint" style="margin-top:0">${t("wiz_consents_hint")}</p>
      ${rows}
    </fieldset>`;
}

/* ── Residencia y términos (brief de Previsión 2026-11-26) ───────────────── */
const PF_PUBLIC_BASE = PLANS_API_URL.replace(/\/planes\/?$/, "");
const WIZARD_LEAD_URL = WIZARD_WEBHOOK_URL.replace(/\/+$/, "") + "/wizard/lead";

/* Lista completa de EE. UU. (50 + DC + PR): no es un dato del negocio, por
   eso es la única que puede ir fija (brief §4.1). Se usa solo cuando la
   empresa todavía no restringe estados. */
const US_STATES = [
  ["AL","Alabama"],["AK","Alaska"],["AZ","Arizona"],["AR","Arkansas"],["CA","California"],
  ["CO","Colorado"],["CT","Connecticut"],["DE","Delaware"],["DC","District of Columbia"],
  ["FL","Florida"],["GA","Georgia"],["HI","Hawaii"],["ID","Idaho"],["IL","Illinois"],
  ["IN","Indiana"],["IA","Iowa"],["KS","Kansas"],["KY","Kentucky"],["LA","Louisiana"],
  ["ME","Maine"],["MD","Maryland"],["MA","Massachusetts"],["MI","Michigan"],["MN","Minnesota"],
  ["MS","Mississippi"],["MO","Missouri"],["MT","Montana"],["NE","Nebraska"],["NV","Nevada"],
  ["NH","New Hampshire"],["NJ","New Jersey"],["NM","New Mexico"],["NY","New York"],
  ["NC","North Carolina"],["ND","North Dakota"],["OH","Ohio"],["OK","Oklahoma"],["OR","Oregon"],
  ["PA","Pennsylvania"],["PR","Puerto Rico"],["RI","Rhode Island"],["SC","South Carolina"],
  ["SD","South Dakota"],["TN","Tennessee"],["TX","Texas"],["UT","Utah"],["VT","Vermont"],
  ["VA","Virginia"],["WA","Washington"],["WV","West Virginia"],["WI","Wisconsin"],["WY","Wyoming"],
];
const ABROAD_COUNTRIES = ["VE","CO","MX","ES","PA","DO","CL","AR","PE","EC","UY","CR","CA","BR","IT","PT"];

function countryName(code) {
  try {
    return new Intl.DisplayNames([currentLang === "en" ? "en" : "es"], { type: "region" }).of(code) || code;
  } catch (_) {
    return code;
  }
}

async function loadResidencias() {
  wizardResidencias = null;
  try {
    const resp = await fetch(PF_PUBLIC_BASE + "/residencias");
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    const d = await resp.json();
    wizardResidencias = {
      restringe: d && d.restringe === true,
      pais: (d && d.pais) || "US",
      estados: Array.isArray(d && d.estados) ? d.estados.filter((e) => e && e.codigo) : [],
    };
  } catch (e) {
    /* Sin respuesta: se ofrece la lista completa. Si Previsión sí restringe,
       rechaza la compra con residencia_no_habilitada y el wizard vuelve acá
       con la lista que trae ese error. */
    console.warn("Residencias no disponibles:", e.message);
    wizardResidencias = { restringe: false, pais: "US", estados: [] };
  }
  if (wizardOpen && wizardStep === S_RES) { renderWizardStep(); updateWizardFooter(); }
}

async function loadCondiciones() {
  const planId = PLANS[wizardSelectedPlan]?.id;
  wizardCondiciones = { status: "loading", vigente: null };
  try {
    if (!planId) throw new Error("plan sin id");
    const resp = await fetch(PF_PUBLIC_BASE + "/condiciones?plan_id=" + encodeURIComponent(planId));
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    const d = await resp.json();
    const v = d && d.vigente;
    wizardCondiciones = {
      status: "ok",
      vigente: v && v.id ? { id: v.id, version: v.version, titulo: v.titulo || "", texto: v.texto || "", desde: v.vigente_desde || null } : null,
    };
  } catch (e) {
    /* Si el plan sí tenía términos, Previsión responde condiciones_no_aceptadas
       y el wizard los vuelve a pedir. */
    console.warn("Condiciones no disponibles:", e.message);
    wizardCondiciones = { status: "error", vigente: null };
  }
  if (wizardOpen && wizardStep === S_SUM) { renderWizardStep(); updateWizardFooter(); }
}

/* Estados que se muestran en el selector. */
function residenceOptions() {
  const R = wizardResidencias;
  if (R && R.restringe) return R.estados.map((e) => [e.codigo, e.nombre || e.codigo]);
  return US_STATES;
}

function enabledStatesText() {
  const R = wizardResidencias;
  return R && R.restringe ? R.estados.map((e) => e.nombre || e.codigo).join(", ") : "";
}

/* true = el comprador vive donde no se vende en línea: no se llega al pago. */
function wizardResidenceBlocked() {
  return !!(wizardResidencias && wizardResidencias.restringe && wizardResidence.choice === "__other__");
}

/* { pais, estado } para POST /compras, o null si falta elegir. */
function wizardResidencia() {
  const R = wizardResidencias;
  const c = wizardResidence.choice;
  if (!c || c === "__other__") return null;
  if (c === "__abroad__") return wizardResidence.country ? { pais: wizardResidence.country } : null;
  return { pais: (R && R.restringe && R.pais) || "US", estado: c };
}

function renderStepResidence() {
  const R = wizardResidencias;
  if (!R) {
    return `<p class="form-hint" role="status">${t("wiz_res_loading")}</p>`;
  }
  const c = wizardResidence.choice;
  const opts = residenceOptions()
    .map(([code, name]) => `<option value="${escapeHTML(code)}"${c === code ? " selected" : ""}>${escapeHTML(name)}</option>`)
    .join("");
  const extra = R.restringe
    ? `<option value="__other__"${c === "__other__" ? " selected" : ""}>${t("wiz_res_other")}</option>`
    : `<option value="__abroad__"${c === "__abroad__" ? " selected" : ""}>${t("wiz_res_abroad")}</option>`;
  const notice = wizardResidenceNotice
    ? `<div class="wizard-error" role="alert" style="margin-bottom:1rem">${escapeHTML(wizardResidenceNotice)}</div>`
    : "";
  const onlyIn = R.restringe && R.estados.length
    ? `<p class="form-hint">${t("wiz_res_only_in")} ${escapeHTML(enabledStatesText())}.</p>`
    : "";
  const abroad = c === "__abroad__"
    ? `<div class="form-row"><div class="form-group">
        <label class="form-label" for="wf-res-country">${t("wiz_res_country")}</label>
        <select class="form-input" id="wf-res-country">
          <option value="">${t("wiz_res_choose")}</option>
          ${ABROAD_COUNTRIES.map((k) => [k, countryName(k)]).sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => `<option value="${k}"${wizardResidence.country === k ? " selected" : ""}>${escapeHTML(n)}</option>`).join("")}
        </select></div></div>`
    : "";
  return `
    ${notice}
    <div class="form-row"><div class="form-group">
      <label class="form-label" for="wf-res">${t("wiz_res_label")}</label>
      <select class="form-input" id="wf-res" aria-describedby="wf-res-help">
        <option value="">${t("wiz_res_choose")}</option>
        ${opts}
        ${extra}
      </select>
      <div id="wf-res-help">${onlyIn}</div>
    </div></div>
    ${abroad}
    ${wizardResidenceBlocked() ? renderResidenceLeadForm() : ""}`;
}

function renderResidenceLeadForm() {
  const L = wizardLead;
  if (L.status === "sent") {
    return `<div class="summary-box" role="status"><p>${t("wiz_lead_sent")}</p></div>`;
  }
  const states = enabledStatesText();
  return `
    <div class="summary-box" id="wf-lead-box">
      <h4>${t("wiz_lead_title")}</h4>
      <p>${t("wiz_res_only_in")} ${escapeHTML(states)}. ${t("wiz_lead_intro")}</p>
      <div class="form-row cols-2">
        <div class="form-group"><label class="form-label" for="wl-name">${t("wiz_fname")}</label>
          <input class="form-input" id="wl-name" type="text" autocomplete="given-name" value="${escapeHTML(L.name)}"></div>
        <div class="form-group"><label class="form-label" for="wl-lastName">${t("wiz_lname")}</label>
          <input class="form-input" id="wl-lastName" type="text" autocomplete="family-name" value="${escapeHTML(L.lastName)}"></div>
      </div>
      <div class="form-row cols-2">
        <div class="form-group"><label class="form-label" for="wl-phone">${t("wiz_phone")}</label>
          <input class="form-input" id="wl-phone" type="tel" autocomplete="tel" value="${escapeHTML(L.phone)}"></div>
        <div class="form-group"><label class="form-label" for="wl-email">Email (${t("wiz_optional")})</label>
          <input class="form-input" id="wl-email" type="email" autocomplete="email" value="${escapeHTML(L.email)}"></div>
      </div>
      <label class="checkbox-row">
        <input type="checkbox" id="wl-consent" ${L.consent ? "checked" : ""}>
        <span class="text">${t("wiz_lead_consent")}</span>
      </label>
      <div style="margin-top:0.75rem">
        <button type="button" class="btn-outline" id="wl-send" ${canSendLead() && L.status !== "sending" ? "" : "disabled"}>${L.status === "sending" ? t("wiz_lead_sending") : t("wiz_lead_send")}</button>
      </div>
      <p id="wl-status" class="form-hint" role="status" aria-live="polite">${L.status === "error" ? t("wiz_lead_error") : ""}</p>
    </div>`;
}

function canSendLead() {
  const L = wizardLead;
  return !!(L.name.trim() && L.lastName.trim() && L.phone.trim() && L.consent);
}

async function sendResidenceLead() {
  if (!canSendLead() || wizardLead.status === "sending") return;
  wizardLead.status = "sending";
  renderWizardStep();
  /* "Otro estado": no se sabe cuál; se registra sin residencia estructurada. */
  try {
    const resp = await fetch(WIZARD_LEAD_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        buyer: { name: wizardLead.name, lastName: wizardLead.lastName, phone: wizardLead.phone, email: wizardLead.email },
        planId: PLANS[wizardSelectedPlan]?.id,
        consent: wizardLead.consent === true,
        lang: currentLang,
        attribution: getAttribution(),
      }),
    });
    const d = await resp.json().catch(() => null);
    wizardLead.status = resp.ok && d && d.success ? "sent" : "error";
  } catch (_) {
    wizardLead.status = "error";
  }
  if (wizardOpen && wizardStep === S_RES) renderWizardStep();
  const st = $("#wl-status") || $("#wf-lead-box");
  st?.focus?.();
}

/* Texto de renovación automática junto al botón de pagar (brief §4.3). */
function wizardRenewalHTML() {
  const s = wizardPaymentSummary();
  const P = window.LegadoWizardPricing;
  if (!s || !P) return "";
  const annual = wizardPaymentType === "annual";
  const amount = P.formatCents(s.recurringCents);
  const mail = '<a href="mailto:soporte@legadoholding.com">soporte@legadoholding.com</a>';
  const res = wizardResidencia();
  const fl = res && res.pais === "US" && res.estado === "FL";
  const es = currentLang === "es";
  const main = es
    ? `Se cobrará <strong>${amount} cada ${annual ? "año" : "mes"}</strong> a tu tarjeta de forma automática hasta que canceles.`
    : `Your card will be charged <strong>${amount} every ${annual ? "year" : "month"}</strong> automatically until you cancel.`;
  const initial = s.initialCents
    ? (es
        ? ` Hoy se cobra además la cuota inicial única de ${P.formatCents(s.initialCents)}.`
        : ` Today you will also be charged the one-time initial fee of ${P.formatCents(s.initialCents)}.`)
    : "";
  const cancel = es
    ? ` Puedes cancelar en cualquier momento desde tu portal de cliente o escribiendo a ${mail}.`
    : ` You can cancel at any time from your customer portal or by writing to ${mail}.`;
  return `<div class="renewal-notice" id="wf-renewal" style="margin-top:1rem;padding:0.875rem 1rem;border:1px solid var(--border, #d1d5db);border-radius:0.5rem;font-size:0.9375rem;line-height:1.5;color:var(--foreground, #17243a)">
      <p style="margin:0">${main}${initial}${cancel}</p>
      ${fl ? `<p style="margin:0.5rem 0 0">${t("wiz_fl_refund")}</p>` : ""}
    </div>`;
}

/* gracias.html repite el texto de renovación y cómo cancelar; los datos van
   por sessionStorage (misma pestaña tras volver de Stripe). */
function rememberPurchaseForThanks() {
  const s = wizardPaymentSummary();
  const P = window.LegadoWizardPricing;
  if (!s || !P) return;
  const res = wizardResidencia();
  try {
    sessionStorage.setItem("legado_last_purchase", JSON.stringify({
      lang: currentLang,
      recurring: P.formatCents(s.recurringCents),
      period: wizardPaymentType === "annual" ? "annual" : "monthly",
      fl: !!(res && res.pais === "US" && res.estado === "FL"),
    }));
  } catch (_) { /* sin storage: gracias.html muestra el texto genérico */ }
}

/* ── Código de asesor ──────────────────────────────────────────────────────
   Si el comprador llegó por el enlace de un vendedor (ya validado), se muestra
   quién lo atiende y no se puede cambiar. Si no, puede escribir el código que
   le dio su asesor (aleatorio o personalizado); se valida contra Previsión y
   se guarda como atribución "manual" (js/attribution.js → setManual). */
function initWizardAsesor() {
  let cur = null;
  try { cur = window.LegadoAttribution && window.LegadoAttribution.current(); } catch (_) {}
  clearTimeout(wizardAsesorTimer);
  if (cur && cur.ref_estado === "valido" && cur.fuente !== "manual") {
    wizardAsesor = { code: cur.ref, estado: "valido", nombre: null, locked: true };
  } else if (cur && cur.ref) {
    wizardAsesor = { code: cur.ref, estado: "checking", nombre: null, locked: false };
  } else {
    wizardAsesor = { code: "", estado: "", nombre: null, locked: false };
  }
  /* Trae el nombre (y valida un código que no estaba confirmado). */
  if (wizardAsesor.code) checkWizardAsesor(wizardAsesor.code);
}

async function checkWizardAsesor(code) {
  let res = { estado: "error", nombre: null };
  try {
    if (window.LegadoAttribution) res = await window.LegadoAttribution.lookupCode(code, VENDEDOR_LOOKUP_URL);
  } catch (_) {}
  if (wizardAsesor.code !== code) return; // el comprador ya escribió otra cosa
  if (wizardAsesor.locked) {
    /* Código de enlace ya validado: solo nos interesa el nombre. */
    if (res.estado === "valido") wizardAsesor.nombre = res.nombre;
  } else {
    wizardAsesor.estado = res.estado;
    wizardAsesor.nombre = res.nombre;
    /* Código vigente según Previsión (si el vendedor lo cambió). */
    wizardAsesor.canon = res.estado === "valido" && res.codigo ? res.codigo : null;
  }
  renderWizardAsesorStatus();
  updateWizardFooter();
}

function wizardAsesorStatusHTML() {
  const es = currentLang === "es";
  const a = wizardAsesor;
  const who = escapeHTML(a.nombre || a.code);
  switch (a.estado) {
    case "valido":
      return `<span style="color:#15803d">✓ ${es ? "Te atiende" : "Your advisor"}: <strong>${who}</strong></span>`;
    case "checking":
      return es ? "Verificando código…" : "Checking code…";
    case "short":
      return `<span class="form-error">${es ? "El código tiene al menos 4 caracteres." : "Codes have at least 4 characters."}</span>`;
    case "invalido":
      return `<span class="form-error">${es ? "No encontramos ese código. Revísalo o déjalo en blanco." : "We couldn't find that code. Check it or leave it blank."}</span>`;
    case "error":
      return es ? "No pudimos verificar el código ahora; lo enviaremos igual con tu compra." : "We couldn't verify the code right now; we'll send it with your purchase anyway.";
    default:
      return es ? "Si un asesor te recomendó, escribe su código (opcional)." : "If an advisor referred you, enter their code (optional).";
  }
}

function renderWizardAsesorStatus() {
  const el = $("#asesor-status");
  if (el) el.innerHTML = wizardAsesorStatusHTML();
}

/* Al pasar del paso 0: guarda (o quita) el código manual. Nunca toca un
   código de enlace validado. */
function applyWizardAsesor() {
  const A = window.LegadoAttribution;
  if (!A || wizardAsesor.locked) return;
  try {
    if (wizardAsesor.code && (wizardAsesor.estado === "valido" || wizardAsesor.estado === "error")) {
      A.setManual(wizardAsesor.canon || wizardAsesor.code, wizardAsesor.estado === "valido" ? "valido" : "sin_verificar", { asked: wizardAsesor.code });
    } else if (!wizardAsesor.code) {
      A.clearManual();
    }
  } catch (_) {
    /* la atribución nunca debe bloquear la compra */
  }
}

/* Catálogo de parentescos — server-to-server vía nuestro Worker (el token
   nunca llega al navegador). Se carga una vez por apertura del wizard y
   alimenta el <select> del paso "Familia" (renderStep1) más sus reglas de
   edad/cédula (validateMemberAge). */
async function loadParentescos() {
  if (wizardParentescos.length > 0) return;
  try {
    const resp = await fetch(PARENTESCOS_API_URL);
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    const data = await resp.json();
    wizardParentescos = Array.isArray(data.items) ? data.items : [];
    wizardParentescosError = wizardParentescos.length === 0;
  } catch (e) {
    console.warn("Parentescos no disponibles:", e.message);
    wizardParentescosError = true;
  }
  if (wizardOpen && wizardStep === S_FAM) renderWizardStep();
}

function closeWizard() {
  /* Antes se enviaban aquí los datos del formulario a medio llenar
     ("lead_abandoned"): el Worker los rechazaba (400) y además viajaban datos
     personales sin consentimiento. Se quitó; si se quiere recuperar
     abandonos, hacerlo con consentimiento explícito vía POST /solicitudes. */
  wizardOpen = false;
  unmountWizardTurnstile();
  $("#wizard-overlay").classList.add("hidden");
  restoreFocus();
}

/* =============================================================================
   PLAN DETAILS MODAL — emergente con el campo `notes` del producto
   ============================================================================= */
function openPlanDetails(planId) {
  const plan = PLANS[planId];
  if (!plan) return;
  const name = t(`plan_${planId}_name`);
  const rawNotes = (plan.notes || "").trim();
  const bodyHTML = rawNotes
    ? rawNotes
        .split(/\n+/)
        .map((line) => `<p>${escapeHTML(line.trim())}</p>`)
        .join("")
    : `<p>${t("plan_details_empty")}</p>`;
  /* Política de cancelación (brief de Previsión §4.4): solo Florida por ahora. */
  const bodyWithPolicy = bodyHTML + `<p class="plan-details-policy"><strong>${t("wiz_fl_refund")}</strong></p>`;
  let overlay = document.getElementById("plan-details-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "plan-details-overlay";
    overlay.className = "plan-details-overlay";
    document.body.appendChild(overlay);
  }
  overlay.innerHTML = `
    <div class="plan-details-modal" role="dialog" aria-modal="true" aria-labelledby="plan-details-title">
      <div class="plan-details-header">
        <div>
          <p class="plan-details-eyebrow">${t("plan_details_title")}</p>
          <h3 id="plan-details-title" class="plan-details-name">${name}</h3>
        </div>
        <button id="plan-details-close" class="plan-details-close" aria-label="Cerrar">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="20" height="20">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>
      <div class="plan-details-body">${bodyWithPolicy}</div>
    </div>`;
  overlay.classList.remove("hidden");
  document.body.style.overflow = "hidden";
}

function closePlanDetails() {
  const overlay = document.getElementById("plan-details-overlay");
  if (overlay) overlay.classList.add("hidden");
  document.body.style.overflow = "";
}

function showWizardSuccessScreen(email) {
  wizardSubmitted = true;
  const isEs = currentLang === "es";
  const msg = isEs
    ? `Tu solicitud fue recibida correctamente. Recibirás un correo en <strong>${escapeHTML(email)}</strong> con el enlace para completar tu pago.`
    : `Your request was received successfully. You will receive an email at <strong>${escapeHTML(email)}</strong> with the link to complete your payment.`;
  const closeLabel = isEs ? "Cerrar" : "Close";

  const body = $("#wizard-body");
  if (body) {
    body.innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:center;gap:1.5rem;padding:2rem 1rem;text-align:center;">
        <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="9 12 11 14 15 10"/></svg>
        <p style="font-size:1rem;color:#374151;line-height:1.6;">${msg}</p>
        <button class="btn-back" id="wizard-success-close-btn">${closeLabel}</button>
      </div>`;
    $("#wizard-success-close-btn")?.addEventListener("click", closeWizard);
  }

  const footer = $(".wizard-footer");
  if (footer) footer.style.display = "none";
  const steps = $("#wizard-steps");
  if (steps) steps.style.display = "none";
}

/* ── Accesibilidad: foco en diálogos ──────────────────────────────────────
   Al abrir un diálogo se guarda el elemento que tenía el foco para
   devolverlo al cerrar; dentro del wizard, Tab no se escapa del modal. */
let lastFocusBeforeDialog = null;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function trapFocus(e, container) {
  if (!container) return;
  const items = $$(FOCUSABLE, container).filter((el) => el.offsetParent !== null);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  } else if (!container.contains(document.activeElement)) {
    e.preventDefault();
    first.focus();
  }
}

function restoreFocus() {
  const el = lastFocusBeforeDialog;
  lastFocusBeforeDialog = null;
  if (el && document.body.contains(el)) {
    try { el.focus(); } catch (_) { /* nada */ }
  }
}

/* Anuncia el paso actual a lectores de pantalla y lleva el foco al
   contenido del paso (si no, el foco queda en un botón que ya no existe). */
function announceWizardStep() {
  const live = $("#wizard-live");
  const labels = wizardStepLabels();
  if (live) live.textContent = `${t("step_word")} ${wizardStep + 1} / ${labels.length}: ${labels[wizardStep]}`;
  const first = $(FOCUSABLE, $("#wizard-body"));
  (first || $("#wizard-body"))?.focus();
}

function wizardStepLabels() {
  return [
    t("wiz_step_residence"),
    t("wiz_step_data"),
    t("wiz_step_family"),
    t("wiz_step_payment"),
    t("wiz_step_summary"),
  ];
}

function renderWizardContent() {
  renderWizardSteps();
  renderWizardStep();
  updateWizardFooter();
  const nameEl = $("#wizard-plan-name");
  if (nameEl) {
    if (wizardSelectedPlan) {
      nameEl.textContent = t(`plan_${wizardSelectedPlan}_name`);
      nameEl.style.display = "";
    } else {
      nameEl.style.display = "none";
    }
  }
}

function renderWizardSteps() {
  const el = $("#wizard-steps");
  if (!el) return;
  const labels = wizardStepLabels();
  el.innerHTML = labels
    .map((label, i) => {
      const dotClass =
        i < wizardStep ? "done" : i === wizardStep ? "active" : "inactive";
      const labelClass = i <= wizardStep ? "active" : "inactive";
      return `
      <div class="step-dot-wrap" role="listitem"${i === wizardStep ? ' aria-current="step"' : ""}>
        <div class="step-dot ${dotClass}" aria-hidden="true">
          ${
            i < wizardStep
              ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`
              : i + 1
          }
        </div>
        <span class="step-label ${labelClass}"><span class="sr-only">${t("step_word")} ${i + 1}${i < wizardStep ? " ✓" : ""}: </span>${label}</span>
        ${i < labels.length - 1 ? `<div class="step-line ${i < wizardStep ? "done" : ""}"></div>` : ""}
      </div>`;
    })
    .join("");
}

function renderWizardStep() {
  const body = $("#wizard-body");
  if (!body) return;
  /* Re-render sin perder el foco del campo que el usuario estaba usando
     (teclado y lectores de pantalla). */
  const a = document.activeElement;
  const focusKey = a && body.contains(a)
    ? (a.id ? "#" + a.id
      : a.dataset && a.dataset.idx != null ? `[data-idx="${a.dataset.idx}"][data-field="${a.dataset.field}"]` : null)
    : null;
  body.innerHTML = "";
  const div = document.createElement("div");
  div.className = "wizard-step active";
  if (wizardStep === S_RES) div.innerHTML = renderStepResidence();
  else if (wizardStep === S_DATA) div.innerHTML = renderStep0();
  else if (wizardStep === S_FAM) div.innerHTML = renderStep1();
  else if (wizardStep === S_PAY) div.innerHTML = renderStep2();
  else if (wizardStep === S_SUM) div.innerHTML = renderStep3();
  body.appendChild(div);
  bindWizardStepEvents();
  if (focusKey) $(focusKey, body)?.focus();
}

function renderStep0() {
  const b = wizardBuyer;
  const maxAge = PLANS[wizardSelectedPlan]?.maxAge || 65;
  const minDate = (() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - maxAge);
    return d.toISOString().split("T")[0];
  })();
  const maxDate = (() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 18);
    return d.toISOString().split("T")[0];
  })();
  return `
    <div class="form-row cols-2">
      <div class="form-group"><label class="form-label">${t("wiz_fname")}</label>
        <input class="form-input" id="wf-name" type="text" value="${escapeHTML(b.name)}" placeholder="${t("wiz_fname")}"></div>
      <div class="form-group"><label class="form-label">${t("wiz_lname")}</label>
        <input class="form-input" id="wf-lastName" type="text" value="${escapeHTML(b.lastName)}" placeholder="${t("wiz_lname")}"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">${t("wiz_cedula")}</label>
        <input class="form-input" id="wf-cedula" type="text" value="${escapeHTML(b.cedula)}" placeholder="V-12345678"></div>
    </div>
    <div class="form-row cols-2">
      <div class="form-group"><label class="form-label">${t("wiz_phone")}</label>
        <input class="form-input" id="wf-phone" type="tel" value="${escapeHTML(b.phone)}" placeholder="+1 (555) 000-0000"></div>
      <div class="form-group"><label class="form-label">Email</label>
        <input class="form-input" id="wf-email" type="email" value="${escapeHTML(b.email)}" placeholder="correo@email.com"></div>
    </div>
    <div class="form-row cols-2">
      <div class="form-group"><label class="form-label">${t("wiz_birth")}</label>
        <input class="form-input" id="wf-birthDate" type="date" value="${b.birthDate}" min="${minDate}" max="${maxDate}">
        <div id="age-error" class="form-error" role="alert" style="display:none">
          ${currentLang === "es" ? "Edad máxima permitida: " + maxAge + " años" : "Maximum allowed age: " + maxAge + " years"}
        </div>
      </div>
      <div class="form-group"><label class="form-label">${currentLang === "es" ? "Código Postal (ZIP)" : "ZIP Code"}</label>
        <input class="form-input" id="wf-zip" type="text" value="${escapeHTML(b.zip)}" placeholder="33101" maxlength="10"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">${currentLang === "es" ? "Código de asesor" : "Advisor code"}</label>
        ${
          wizardAsesor.locked
            ? ""
            : `<input class="form-input" id="wf-asesor" type="text" value="${escapeHTML(wizardAsesor.code)}" placeholder="${currentLang === "es" ? "Opcional" : "Optional"}" maxlength="20" autocomplete="off" spellcheck="false">`
        }
        <div id="asesor-status" style="font-size:0.8125rem;margin-top:0.35rem;color:var(--muted-foreground)">${wizardAsesorStatusHTML()}</div>
      </div>
    </div>
    ${wizardConsentsHTML()}`;
}

/* Encuentra el parentesco elegido para un familiar por id (número, viene del
   <select> poblado desde wizardParentescos). */
function findParentesco(id) {
  return wizardParentescos.find((p) => String(p.id) === String(id)) || null;
}

/* Valida edad de un familiar contra el parentesco elegido — reemplaza el
   viejo tope fijo por plan (validateAge/maxAge) porque la API valida contra
   el rango edad_min/edad_max del parentesco, no del plan. */
function validateMemberAge(birthDate, parentesco) {
  if (!birthDate || !parentesco) return true;
  const birth = new Date(birthDate);
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
  const min = Number.isFinite(parentesco.edad_min) ? parentesco.edad_min : 0;
  const max = Number.isFinite(parentesco.edad_max) ? parentesco.edad_max : 120;
  return age >= min && age <= max;
}

function renderStep1() {
  const minDate = (() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 120);
    return d.toISOString().split("T")[0];
  })();
  const maxDate = new Date().toISOString().split("T")[0];

  const parentescoOptions = (selectedId) =>
    `<option value="">${currentLang === "es" ? "Selecciona..." : "Select..."}</option>` +
    wizardParentescos
      .map(
        (p) =>
          `<option value="${p.id}"${String(selectedId) === String(p.id) ? " selected" : ""}>${escapeHTML(p.nombre)}</option>`,
      )
      .join("");

  const cards = wizardFamily
    .map((m, i) => {
      const parentesco = findParentesco(m.parentescoId);
      const ageOk = validateMemberAge(m.birthDate, parentesco);
      const cedulaRequired = parentesco && parentesco.permite_sin_cedula === false;
      const cedulaMissing = cedulaRequired && !m.cedula;
      return `
    <div class="family-card">
      <div class="family-card-header">
        <span class="family-card-title">${t("wiz_member")} ${i + 1}</span>
        <button class="family-remove-btn" data-remove="${i}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a1 1 0 011-1h4a1 1 0 011 1v2"/></svg>
        </button>
      </div>
      <div class="form-row cols-2">
        <div class="form-group"><label class="form-label">${t("wiz_fname")}</label>
          <input class="form-input fm-input" data-idx="${i}" data-field="name" type="text" value="${escapeHTML(m.name)}"></div>
        <div class="form-group"><label class="form-label">${t("wiz_lname")}</label>
          <input class="form-input fm-input" data-idx="${i}" data-field="lastName" type="text" value="${escapeHTML(m.lastName)}"></div>
        <div class="form-group"><label class="form-label">${t("wiz_relation")}</label>
          <select class="form-input fm-input" data-idx="${i}" data-field="parentescoId">${parentescoOptions(m.parentescoId)}</select>
        </div>
        <div class="form-group"><label class="form-label">${t("wiz_cedula")}</label>
          <input class="form-input fm-input" data-idx="${i}" data-field="cedula" type="text" value="${escapeHTML(m.cedula)}">
          ${cedulaMissing ? `<div class="form-error">${currentLang === "es" ? "Cédula obligatoria para este parentesco" : "ID number required for this relationship"}</div>` : ""}
        </div>
        <div class="form-group"><label class="form-label">${t("wiz_birth")}</label>
          <input class="form-input fm-input" data-idx="${i}" data-field="birthDate" type="date" value="${m.birthDate}" min="${minDate}" max="${maxDate}">
          ${m.birthDate && parentesco && !ageOk ? `<div class="form-error">${currentLang === "es" ? `Edad fuera de rango (${parentesco.edad_min}-${parentesco.edad_max} años)` : `Age out of range (${parentesco.edad_min}-${parentesco.edad_max} years)`}</div>` : ""}
        </div>
      </div>
    </div>`;
    })
    .join("");

  return `
    <p style="color:var(--muted-foreground);font-size:0.875rem;margin-bottom:1.25rem">${t("wiz_family_hint")}</p>
    ${
      wizardParentescosError && wizardParentescos.length === 0
        ? `<div class="wizard-error" style="margin-bottom:1rem">${
            currentLang === "es"
              ? "No pudimos cargar la lista de parentescos. Revisa tu conexión e intenta de nuevo."
              : "We couldn't load the relationship list. Check your connection and try again."
          }<div style="margin-top:0.5rem"><button class="btn-outline" id="btn-retry-parentescos">${
            currentLang === "es" ? "Reintentar" : "Retry"
          }</button></div></div>`
        : ""
    }
    <div id="family-cards">${cards}</div>
    ${
      wizardFamily.length < 6
        ? `
      <button class="btn-add-family" id="btn-add-family">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        ${t("wiz_add_family")}
      </button>`
        : ""
    }`;
}

function renderStep2() {
  const plan = PLANS[wizardSelectedPlan];
  const isSelecto = plan.initial !== undefined;
  const monthlyLabel =
    currentLang === "es"
      ? "Domiciliar a tarjeta de crédito"
      : "Charge to credit card";
  const annualSub =
    currentLang === "es" ? "¡Oferta de lanzamiento!" : "Launch offer!";

  // Get method display name
  const getMethodName = (method) => {
    switch (method) {
      case "card":
        return t("wiz_method_card");
      case "zelle":
        return t("wiz_method_zelle");
      case "bank":
        return t("wiz_method_bank");
      default:
        return method;
    }
  };

  const P = window.LegadoWizardPricing;
  const fmtRecurring = (type) => {
    const s = P.summary(plan, type);
    return s ? P.formatCents(s.recurringCents) : (type === "monthly" ? plan.monthly : plan.annual);
  };
  const initialNote = isSelecto
    ? `<p class="payment-option-sub">+ ${t("wiz_initial_once")}: ${plan.initialCents ? P.formatCents(plan.initialCents) : plan.initial}</p>`
    : "";
  const option = (type, title, sub, subClass, per) => {
    const sel = wizardPaymentType === type;
    return `<button type="button" role="radio" aria-checked="${sel}" class="payment-option${sel ? " selected" : ""}" data-type="${type}">
      <span class="payment-option-check" aria-hidden="true"></span>
      <div class="payment-option-body">
        <p class="payment-option-title">${title}</p>
        <p class="payment-option-sub${subClass}">${sub}</p>
        ${initialNote}
      </div>
      <div class="payment-option-price">${fmtRecurring(type)}<span>${per}</span></div>
    </button>`;
  };
  const types = P.availableTypes(plan);
  const monthlyBtn = types.includes("monthly")
    ? option("monthly", t("wiz_monthly_title"), monthlyLabel, "", t("plan_mo"))
    : "";
  const annualBtn = types.includes("annual")
    ? option("annual", t("wiz_annual_title"), annualSub, " highlight", t("wiz_yr"))
    : "";

  return `
    <p style="color:var(--muted-foreground);font-size:0.875rem;margin-bottom:0.5rem">${t("wiz_select_billing")}</p>
    <div role="radiogroup" aria-label="${t("wiz_select_billing")}">
    ${monthlyBtn}
    ${annualBtn}
    </div>
    <p class="form-hint payment-choose-hint"${wizardPaymentType ? ' style="display:none"' : ""}>${t("wiz_choose_billing")}</p>
    `;
}

/* Frecuencia elegida y válida para el plan (si no, el wizard no avanza). */
function wizardPaymentSummary() {
  const plan = PLANS[wizardSelectedPlan];
  return plan && window.LegadoWizardPricing
    ? window.LegadoWizardPricing.summary(plan, wizardPaymentType)
    : null;
}

function renderStep3() {
  const plan = PLANS[wizardSelectedPlan];
  const planName = t(`plan_${wizardSelectedPlan}_name`);
  const P = window.LegadoWizardPricing;
  const s = wizardPaymentSummary();
  const isAnnual = wizardPaymentType === "annual";
  const billingMode = isAnnual ? t("wiz_annual_title") : t("wiz_monthly_title");
  /* El paso 3 solo se alcanza con una frecuencia válida (canWizardNext). */
  const amountRows = s
    ? `
      <div class="summary-row"><span class="label">${isAnnual ? t("wiz_sum_recurring_yr") : t("wiz_sum_recurring_mo")}</span><span class="value">${P.formatCents(s.recurringCents)}${isAnnual ? t("wiz_yr") : t("plan_mo")}</span></div>
      ${s.initialCents ? `<div class="summary-row"><span class="label">${t("wiz_initial_once")}</span><span class="value">${P.formatCents(s.initialCents)}</span></div>` : ""}
      <div class="summary-row"><span class="label">${t("wiz_sum_first_charge")}</span><span class="value highlight" data-first-charge="${s.firstChargeCents}">${P.formatCents(s.firstChargeCents)}</span></div>`
    : "";
  const res = wizardResidencia();
  const resLabel = res
    ? (res.estado
        ? escapeHTML((residenceOptions().find(([k]) => k === res.estado) || [res.estado, res.estado])[1])
        : escapeHTML(countryName(res.pais)))
    : "";

  /* Términos: los publicados en Previsión para el plan (versión que se
     acepta); si el plan no tiene, se aceptan los generales del sitio. */
  const C = wizardCondiciones;
  let termsBox;
  if (C.status === "loading") {
    termsBox = `<div class="contract-box"><p class="form-hint" role="status">${t("wiz_terms_loading")}</p></div>`;
  } else if (C.vigente) {
    const v = C.vigente;
    termsBox = `
    <div class="contract-box">
      <h4 id="wf-terms-title">${escapeHTML(v.titulo || t("wiz_terms_title"))}</h4>
      <div class="contract-text" tabindex="0" role="region" aria-labelledby="wf-terms-title" style="white-space:pre-wrap">${escapeHTML(v.texto)}</div>
      <p class="form-hint">${t("wiz_terms_version")} ${escapeHTML(String(v.version ?? v.id))}${v.desde ? ` · ${t("wiz_terms_since")} ${escapeHTML(String(v.desde).slice(0, 10))}` : ""}</p>
      <label class="checkbox-row">
        <input type="checkbox" id="terms-check" ${wizardAcceptedTerms ? "checked" : ""}>
        <span class="text">${t("wiz_terms_chk")}</span>
      </label>
    </div>`;
  } else {
    /* El texto de los términos dentro del wizard sale SOLO de Previsión
       (GET /condiciones del tenant lh): es el que queda registrado como
       aceptado. Si el plan todavía no tiene una versión publicada allí, se
       enlazan las páginas públicas del sitio. */
    termsBox = `
    <div class="contract-box">
      <h4 id="wf-terms-title">${t("wiz_terms_title")}</h4>
      <p style="margin:0.5rem 0 0.75rem"><a href="terminos-condiciones.html" target="_blank" rel="noopener" style="color:var(--legado-navy,#263c5b);font-weight:600;text-decoration:underline">${t("wiz_terms_open")}</a> · <a href="politica-privacidad.html" target="_blank" rel="noopener" style="color:var(--legado-navy,#263c5b);font-weight:600;text-decoration:underline">${t("wiz_privacy_open")}</a></p>
      <label class="checkbox-row">
        <input type="checkbox" id="terms-check" ${wizardAcceptedTerms ? "checked" : ""}>
        <span class="text">${t("wiz_terms_chk_site")}</span>
      </label>
    </div>`;
  }
  const notice = wizardSummaryNotice
    ? `<div class="wizard-error" role="alert" style="margin-bottom:1rem">${escapeHTML(wizardSummaryNotice)}</div>`
    : "";

  return `
    ${notice}
    <div class="summary-box">
      <h4>${t("wiz_summary_title")}</h4>
      <div class="summary-row"><span class="label">${t("wiz_sum_plan")}</span><span class="value">${planName}</span></div>
      <div class="summary-row"><span class="label">${t("wiz_sum_billing")}</span><span class="value" data-billing="${s ? s.frecuenciaPago : ""}">${billingMode} <button type="button" class="summary-change-btn" id="wizard-change-billing">${t("wiz_change")}</button></span></div>
      ${amountRows}
      <div class="summary-row"><span class="label">${t("wiz_sum_buyer")}</span><span class="value">${escapeHTML(wizardBuyer.name)} ${escapeHTML(wizardBuyer.lastName)}</span></div>
      <div class="summary-row"><span class="label">${t("wiz_sum_members")}</span><span class="value">${wizardFamily.length}</span></div>
      ${resLabel ? `<div class="summary-row"><span class="label">${t("wiz_sum_residence")}</span><span class="value">${resLabel}</span></div>` : ""}
    </div>
    ${termsBox}
    ${TURNSTILE_SITEKEY ? '<div id="wf-turnstile" class="wizard-turnstile" style="margin-top:1rem;display:flex;justify-content:center"></div><p id="wf-turnstile-msg" class="form-hint" style="text-align:center"></p>' : ""}
    ${wizardRenewalHTML()}`;
}

/* =============================================================================
   CARD CONFIRM STEP — flujo de confirmación de datos para pago con tarjeta
   ============================================================================= */
function validateAge(dateStr, maxAge) {
  if (!dateStr) return true;
  const birth = new Date(dateStr);
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
  return age <= (maxAge || 65);
}

function bindWizardStepEvents() {
  if (wizardStep === S_RES) {
    $("#wf-res")?.addEventListener("change", (e) => {
      wizardResidence.choice = e.target.value;
      if (wizardResidence.choice !== "__abroad__") wizardResidence.country = "";
      wizardResidenceNotice = "";
      renderWizardStep();
      updateWizardFooter();
      $("#wf-res")?.focus();
    });
    $("#wf-res-country")?.addEventListener("change", (e) => {
      wizardResidence.country = e.target.value;
      updateWizardFooter();
    });
    ["name", "lastName", "phone", "email"].forEach((field) => {
      const el = $(`#wl-${field}`);
      el?.addEventListener("input", () => {
        wizardLead[field] = el.value;
        const btn = $("#wl-send");
        if (btn) btn.disabled = !canSendLead();
      });
    });
    $("#wl-consent")?.addEventListener("change", (e) => {
      wizardLead.consent = e.target.checked;
      const btn = $("#wl-send");
      if (btn) btn.disabled = !canSendLead();
    });
    $("#wl-send")?.addEventListener("click", sendResidenceLead);
  }
  if (wizardStep === S_DATA) {
    const maxAge = PLANS[wizardSelectedPlan]?.maxAge || 65;
    ["name", "lastName", "cedula", "phone", "email", "birthDate", "zip"].forEach(
      (field) => {
        const el = $(`#wf-${field}`);
        if (!el) return;
        el.addEventListener("input", () => {
          wizardBuyer[field] = el.value;
          if (field === "birthDate") {
            const err = $("#age-error");
            if (err)
              err.style.display = !validateAge(el.value, maxAge) ? "" : "none";
          }
          updateWizardFooter();
        });
      },
    );
    document.querySelectorAll("[data-consent]").forEach((el) =>
      el.addEventListener("change", (e) => {
        wizardConsents[e.target.dataset.consent] = e.target.checked;
      }),
    );
    const asesorEl = $("#wf-asesor");
    asesorEl?.addEventListener("input", () => {
      const code = asesorEl.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 20);
      if (code !== asesorEl.value) asesorEl.value = code;
      clearTimeout(wizardAsesorTimer);
      wizardAsesor.code = code;
      wizardAsesor.nombre = null;
      wizardAsesor.canon = null;
      if (!code) wizardAsesor.estado = "";
      else if (code.length < 4) wizardAsesor.estado = "short";
      else {
        wizardAsesor.estado = "checking";
        wizardAsesorTimer = setTimeout(() => checkWizardAsesor(code), 600);
      }
      renderWizardAsesorStatus();
      updateWizardFooter();
    });
  }
  if (wizardStep === S_FAM) {
    $$(".family-remove-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        wizardFamily.splice(parseInt(btn.dataset.remove), 1);
        renderWizardStep();
        updateWizardFooter();
      });
    });
    $$(".fm-input").forEach((input) => {
      const evt = input.tagName === "SELECT" ? "change" : "input";
      input.addEventListener(evt, () => {
        wizardFamily[parseInt(input.dataset.idx)][input.dataset.field] =
          input.value;
        if (input.dataset.field === "parentescoId") renderWizardStep();
        updateWizardFooter();
      });
    });
    $("#btn-retry-parentescos")?.addEventListener("click", () => {
      wizardParentescosError = false;
      loadParentescos();
    });
    $("#btn-add-family")?.addEventListener("click", () => {
      if (wizardFamily.length < 6) {
        wizardFamily.push({
          name: "",
          lastName: "",
          cedula: "",
          phone: "",
          birthDate: "",
          parentescoId: "",
        });
        renderWizardStep();
        updateWizardFooter();
      }
    });
  }
  if (wizardStep === S_PAY) {
    // Billing mode (monthly/annual) selection
    $$(".payment-option").forEach((btn) => {
      btn.addEventListener("click", () => {
        wizardPaymentType = btn.dataset.type;
        $$(".payment-option").forEach((b) => {
          b.classList.remove("selected");
          b.setAttribute("aria-checked", "false");
        });
        btn.classList.add("selected");
        btn.setAttribute("aria-checked", "true");
        const hint = $(".payment-choose-hint");
        if (hint) hint.style.display = "none";
        updateWizardFooter();
      });
    });
  }
  if (wizardStep === S_SUM) {
    $("#wizard-change-billing")?.addEventListener("click", () => {
      wizardStep = S_PAY;
      renderWizardContent();
    });
    $("#terms-check")?.addEventListener("change", (e) => {
      wizardAcceptedTerms = e.target.checked;
      updateWizardFooter();
    });
    mountWizardTurnstile();
  }
}

/* =============================================================================
   TURNSTILE — widget del paso "Resumen". El token es de un solo uso: cada
   intento de envío consume el suyo y el widget se vuelve a montar.
   ============================================================================= */
const wizardTurnstile = { widgetId: null, token: null, failed: false };
let turnstileScriptPromise = null;

function loadTurnstileScript() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (turnstileScriptPromise) return turnstileScriptPromise;
  turnstileScriptPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile")));
    s.onerror = () => {
      turnstileScriptPromise = null; /* permite reintentar en el próximo montaje */
      reject(new Error("turnstile"));
    };
    document.head.appendChild(s);
  });
  return turnstileScriptPromise;
}

function unmountWizardTurnstile() {
  if (wizardTurnstile.widgetId !== null && window.turnstile) {
    try { window.turnstile.remove(wizardTurnstile.widgetId); } catch (_) { /* ya no está */ }
  }
  wizardTurnstile.widgetId = null;
  wizardTurnstile.token = null;
}

function setWizardTurnstileMsg(text) {
  const el = $("#wf-turnstile-msg");
  if (el) el.textContent = text || "";
}

function mountWizardTurnstile() {
  if (!TURNSTILE_SITEKEY) return;
  unmountWizardTurnstile();
  wizardTurnstile.failed = false;
  loadTurnstileScript()
    .then((ts) => {
      const box = $("#wf-turnstile");
      if (!box || !wizardOpen || wizardStep !== S_SUM) return;
      wizardTurnstile.widgetId = ts.render(box, {
        sitekey: TURNSTILE_SITEKEY,
        action: "checkout",
        language: currentLang === "en" ? "en" : "es",
        callback: (token) => {
          wizardTurnstile.token = token;
          setWizardTurnstileMsg("");
          updateWizardFooter();
        },
        "expired-callback": () => {
          wizardTurnstile.token = null;
          updateWizardFooter();
        },
        "error-callback": () => {
          wizardTurnstile.token = null;
          updateWizardFooter();
        },
      });
    })
    .catch(() => {
      wizardTurnstile.failed = true;
      setWizardTurnstileMsg(
        currentLang === "es"
          ? "No pudimos cargar la verificación de seguridad. Revisa tu conexión (o desactiva el bloqueador de anuncios) y vuelve a abrir este paso."
          : "We couldn't load the security check. Check your connection (or disable your ad blocker) and reopen this step.",
      );
      updateWizardFooter();
    });
}

function renderWizardFamilyStep() {
  if (wizardOpen && wizardStep === S_FAM) renderWizardStep();
}

function canWizardNext() {
  if (wizardStep === S_RES) return !!wizardResidencias && !wizardResidenceBlocked() && !!wizardResidencia();
  if (wizardStep === S_DATA) {
    const b = wizardBuyer;
    const maxAge = PLANS[wizardSelectedPlan]?.maxAge || 65;
    return !!(
      b.name &&
      b.lastName &&
      b.cedula &&
      b.phone &&
      b.email &&
      b.birthDate &&
      b.zip &&
      validateAge(b.birthDate, maxAge) &&
      /* Código de asesor: opcional, pero si se escribió no puede quedar a
         medio verificar ni inválido (un error de tipeo le quitaba la venta al
         asesor). Si Previsión no responde ("error") se deja seguir. */
      !["short", "checking", "invalido"].includes(wizardAsesor.estado)
    );
  }
  if (wizardStep === S_FAM) {
    return wizardFamily.every((m) => {
      if (!m.name || !m.lastName || !m.parentescoId || !m.birthDate) return false;
      const parentesco = findParentesco(m.parentescoId);
      if (!parentesco) return false;
      if (!validateMemberAge(m.birthDate, parentesco)) return false;
      if (parentesco.permite_sin_cedula === false && !m.cedula) return false;
      return true;
    });
  }
  if (wizardStep === S_PAY) return !!wizardPaymentSummary();
  if (wizardStep === S_SUM) return !!wizardPaymentSummary() && !!wizardResidencia() && wizardCondiciones.status !== "loading" && wizardAcceptedTerms && (!TURNSTILE_SITEKEY || !!wizardTurnstile.token);
  return true;
}

function updateWizardFooter() {
  const footer = $(".wizard-footer");
  if (footer) footer.style.display = "";

  const backBtn = $("#wizard-back-btn");
  const nextBtn = $("#wizard-next-btn");
  if (backBtn) backBtn.classList.toggle("hidden", wizardStep === 0);
  if (nextBtn) {
    nextBtn.disabled = !canWizardNext();
    if (wizardStep === S_SUM) {
      nextBtn.textContent = t("wiz_confirm");
    } else {
      nextBtn.innerHTML =
        t("wiz_next") +
        ` <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`;
    }
  }
}

function wizardNext() {
  if (!canWizardNext()) return;
  if (wizardStep < S_SUM) {
    if (wizardStep === S_DATA) applyWizardAsesor();
    wizardStep++;
    renderWizardContent();
    announceWizardStep();
  } else {
    submitWizard();
  }
}

function wizardBack() {
  if (wizardStep > 0) {
    wizardStep--;
    renderWizardContent();
    announceWizardStep();
  }
}

/* ══════════════════════════════════════════════════════════════════════════
   INCLUSION DEL WEBHOOK AL FLUJO
   ══════════════════════════════════════════════════════════════════════════ */
/* Idempotency-Key del checkout (Previsión, PF-9): UNA clave por intento de
   compra, reutilizada en cada reenvío de los MISMOS datos — así un doble clic o
   un reintento tras un timeout no crea otra compra ni otra sesión de Stripe.
   Si cambia cualquier dato (plan, frecuencia, comprador, familiares,
   atribución), es otra compra: clave nueva. Se guarda en sessionStorage para
   sobrevivir a una recarga de la pestaña. */
const WIZARD_IDEM_KEY = "legado_wizard_idem";

function newIdempotencyKey() {
  try {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
  } catch (_) {
    /* sigue al respaldo */
  }
  return "lh-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) +
    Math.random().toString(36).slice(2);
}

function wizardIdempotencyKey(payload) {
  const fp = JSON.stringify(payload);
  let saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(WIZARD_IDEM_KEY) || "null");
  } catch (_) {
    saved = null;
  }
  if (saved && saved.fp === fp && saved.key) return saved.key;
  const key = newIdempotencyKey();
  try {
    sessionStorage.setItem(WIZARD_IDEM_KEY, JSON.stringify({ fp, key }));
  } catch (_) {
    /* sin storage: la clave vale solo para este envío */
  }
  return key;
}

async function submitWizard() {
  const payload = {
    intent:      "create_payment_intent",
    plan:        wizardSelectedPlan,
    planId:      PLANS[wizardSelectedPlan]?.id,
    paymentType: wizardPaymentType,
    buyer:       wizardBuyer,
    family:      wizardFamily,
    attribution: getAttribution(),
    residencia:  wizardResidencia(),
    lang:        currentLang,
  };
  /* Todos los consentimientos mostrados, marcados o no (un "no" queda como
     Rechazado en la ficha del titular). */
  if (wizardConsentTypes && wizardConsentTypes.length) {
    payload.consentimientos = wizardConsentTypes.map((c) => ({ clave: c.clave, otorgado: wizardConsents[c.clave] === true }));
  }
  /* Versión de los términos aceptada (solo si el plan tiene términos). */
  if (wizardCondiciones.vigente) payload.condicionesVersionId = wizardCondiciones.vigente.id;
  payload.idempotencyKey = wizardIdempotencyKey(payload);
  payload.timestamp = new Date().toISOString();
  /* Fuera de la huella de idempotencia: el token cambia en cada intento. */
  if (wizardTurnstile.token) payload.turnstileToken = wizardTurnstile.token;
  wizardTurnstile.token = null; /* de un solo uso */

  setWizardProcessing(true);

  try {
    /* Sin tope, si el Worker o Previsión se colgaban el spinner no terminaba
       nunca. El Worker ya corta /compras a los 20 s; esto cubre al Worker. */
    const ctrl = new AbortController();
    const wizTimer = setTimeout(() => ctrl.abort(), WIZARD_TIMEOUT_MS);
    const resp = await fetch(WIZARD_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(wizTimer));

    const data = await resp.json().catch(() => null);
    if (!resp.ok) {
      const err = new Error((data && (data.message || data.mensaje)) || "HTTP " + resp.status);
      /* pf_rejected / pf_unavailable traen un mensaje pensado para el usuario
         (worker/src/wizard-compra.js). */
      if (data && data.code && data.message) err.userMessage = data.message;
      err.code = data && data.code;
      err.data = data;
      throw err;
    }

    setWizardProcessing(false);
    wizardSummaryNotice = "";

    /* La compra se paga con Stripe Checkout (link_de_cobro) — el navegador
       redirige ahí; el contrato solo queda activo tras el webhook firmado de
       Stripe, no por esta respuesta. Ver docs/api-publica-wizard.md. */
    if (data && data.estado === "pendiente_pago" && data.linkDeCobro) {
      rememberPurchaseForThanks();
      window.location.href = data.linkDeCobro;
      return;
    }
    /* "pendiente" no debería ocurrir para LH con forma_pago:"tarjeta", pero
       queda como fallback defensivo (ej.: si el tenant cambia de método). */
    showWizardSuccessScreen(wizardBuyer.email);
  } catch (e) {
    console.error("Webhook error:", e);
    setWizardProcessing(false);
    /* Estado no habilitado (Previsión manda la lista vigente): volver al paso
       de residencia con el mensaje y el formulario de contacto. */
    if (e && e.code === "pf_residencia") {
      const h = e.data && e.data.habilitados;
      if (h && Array.isArray(h.estados) && h.estados.length) {
        wizardResidencias = { restringe: true, pais: h.pais || "US", estados: h.estados.filter((x) => x && x.codigo) };
      }
      const enabled = wizardResidencias && wizardResidencias.estados.some((x) => x.codigo === wizardResidence.choice);
      if (!enabled) wizardResidence = { choice: wizardResidencias && wizardResidencias.restringe ? "__other__" : "", country: "" };
      wizardResidenceNotice = t("wiz_res_rejected") + (enabledStatesText() ? " " + t("wiz_res_only_in") + " " + enabledStatesText() + "." : "");
      wizardStep = S_RES;
      renderWizardContent();
      return;
    }
    /* Los términos cambiaron mientras compraba: volver a pedirlos. */
    if (e && e.code === "pf_condiciones") {
      wizardAcceptedTerms = false;
      wizardSummaryNotice = t("wiz_terms_changed");
      wizardStep = S_SUM;
      renderWizardContent();
      loadCondiciones();
      return;
    }
    /* Los mensajes del Worker están en español; en inglés se usan textos
       propios según el caso. */
    const timedOut = e && e.name === "AbortError";
    let msg;
    if (currentLang === "es") {
      msg = timedOut
        ? "El sistema está tardando más de lo normal. Tu solicitud pudo haberse registrado: si vuelves a intentarlo con los mismos datos no se creará un cobro duplicado."
        : e.userMessage || "Error de conexión. Por favor intenta de nuevo.";
    } else {
      msg = timedOut
        ? "The system is taking longer than usual. Your request may have gone through: retrying with the same details will not create a duplicate charge."
        : "Connection error. Please try again.";
    }
    showWizardError(msg);
  }
}

/* Helper para controlar estado de processing dentro del wizard */
function setWizardProcessing(on) {
  const overlay = $("#wizard-overlay");
  const nextBtn = $("#wizard-next-btn");
  const backBtn = $("#wizard-back-btn");
  if (nextBtn) nextBtn.disabled = on;
  if (backBtn) backBtn.disabled = on;
  if (overlay) overlay.classList.toggle("wizard-processing", !!on);
}

/* Muestra un mensaje informativo dentro del wizard */
function showWizardInfo(title, link, text) {
  const body = $("#wizard-body");
  if (!body) {
    showToast(text || title, "info");
    return;
  }
  const htmlParts = [];
  if (title)
    htmlParts.push(`<div class="wizard-info-title">${escapeHTML(title)}</div>`);
  if (text)
    htmlParts.push(`<div class="wizard-info-text">${escapeHTML(text)}</div>`);
  if (link)
    htmlParts.push(
      `<div class="wizard-info-link"><a href="${escapeHTML(link)}" target="_blank" rel="noopener">${link}</a></div>`,
    );
  htmlParts.push(
    '<div style="margin-top:1rem"><button id="wizard-retry-btn" class="btn-outline">Volver a intentar</button></div>',
  );
  body.innerHTML = htmlParts.join("");
  $("#wizard-retry-btn")?.addEventListener("click", () => {
    renderWizardContent();
  });
}

/* Muestra un error dentro del wizard con botón reintentar */
function showWizardError(msg) {
  const body = $("#wizard-body");
  if (!body) {
    showToast(msg, "error");
    return;
  }
  body.innerHTML = `<div class="wizard-error">${escapeHTML(msg)}</div><div style="margin-top:1rem"><button id="wizard-retry-btn" class="btn-outline">Reintentar</button></div>`;
  $("#wizard-retry-btn")?.addEventListener("click", () => {
    renderWizardContent();
  });
}


function initWizard() {
  /* Botones de planes — creados dinámicamente por renderPlans().
     Delegación para capturar clicks en .plan-btn-primary con data-plan */
  document.addEventListener("click", (e) => {
    const buyBtn = e.target.closest(".plan-btn-primary[data-plan]");
    if (buyBtn && buyBtn.dataset.plan) {
      openWizard(buyBtn.dataset.plan);
      return;
    }
    const detailsBtn = e.target.closest("[data-plan-details]");
    if (detailsBtn && detailsBtn.dataset.planDetails) {
      openPlanDetails(detailsBtn.dataset.planDetails);
      return;
    }
    const detailsClose = e.target.closest("#plan-details-close");
    if (detailsClose) {
      closePlanDetails();
      return;
    }
    if (e.target.id === "plan-details-overlay") closePlanDetails();
  });

  $("#wizard-overlay")?.addEventListener("click", (e) => {
    if (e.target === $("#wizard-overlay")) closeWizard();
  });
  $("#wizard-close-btn")?.addEventListener("click", closeWizard);
  $("#wizard-next-btn")?.addEventListener("click", wizardNext);
  $("#wizard-back-btn")?.addEventListener("click", wizardBack);
  document.addEventListener("keydown", (e) => {
    /* El foco no sale del wizard con Tab (diálogo modal). */
    if (e.key === "Tab" && wizardOpen) trapFocus(e, $(".wizard-modal"));
    if (e.key === "Escape" && !$("#chatbot-overlay").classList.contains("hidden")) {
      closeChat();
      return;
    }
    if (e.key === "Escape" && wizardOpen) closeWizard();
    if (e.key === "Escape") {
      const overlay = document.getElementById("plan-details-overlay");
      if (overlay && !overlay.classList.contains("hidden")) closePlanDetails();
    }
  });
}

/* =============================================================================
   TOAST
   ============================================================================= */
function showToast(msg, type = "info") {
  const container = $("#toast-container");
  if (!container) return;
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 4500);
}

/* =============================================================================
   ICONS
   ============================================================================= */
/* Ícono de marca LEGADO (círculos concéntricos, sin el nombre) usado en el
   header del chat de Alma — mismo ícono en modo normal y de emergencia. */
function almaIconHTML() {
  return `<img src="images/IconoLegado.png" alt="Alma" width="20" height="20">`;
}

/* =============================================================================
   INIT — punto de entrada
   ============================================================================= */
document.addEventListener("DOMContentLoaded", () => {
  /* Idioma inicial: preferencia guardada > idioma del navegador > es */
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === "es" || saved === "en") {
      currentLang = saved;
    } else if ((navigator.language || "").toLowerCase().startsWith("en")) {
      currentLang = "en";
    }
  } catch (e) {
    /* Storage bloqueado — se queda en el default "es" */
  }
  document.documentElement.lang = currentLang;

  /* Botones de cambio de idioma */
  $$("[data-toggle-lang]").forEach((btn) =>
    btn.addEventListener("click", toggleLang),
  );

  /* Render inicial con datos de respaldo, luego actualizar desde la API */
  renderPlans();
  renderSteps();
  renderTestimonials();
  applyLanguage();
  loadPlansFromAPI();

  /* Configurar IntersectionObserver para animaciones reveal */
  revealObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add("visible");
          revealObserver.unobserve(e.target);
        }
      });
    },
    { threshold: 0.12 },
  );

  $$(".reveal").forEach((el) => revealObserver.observe(el));

  initNav();
  initChat();
  initWizard();
  initReveal();
  initCookieConsent();

  console.log("LEGADO v4 initialized ✓");
});

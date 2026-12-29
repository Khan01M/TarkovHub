// Создан scripts/map-floors.py из maps.json tarkov.dev — руками не править, пересобрать скриптом.
// h — высоты [от, до) в метрах игры (y); b — прямоугольники [x1, z1, x2, z2], где этот этаж есть.
import type { MapFloors } from './mapFloors';

export const FLOORS: Record<string, MapFloors> = {
  "customs": { ground: "1 этаж и улица", floors: [
    {"name":"2 этаж","short":"2","id":"Second_Floor","svg":true,"ext":[{"h":[2.7,6.5],"b":[[243,190,165,125],[116,-83,72,-170],[356,-30,341,-84],[334,-52,321,-59],[589,10,577,-1],[580,-104,532,-134],[625,-120,599,-139]]},{"h":[5.7,1000],"b":[[580,-104,532,-134],[-199,-90,-223,-131],[239,3,169,-160],[336,-56,316,-95],[584,-46,556,-92],[93,0,65,-22]]},{"h":[14,15],"b":[[497,-44,450,-90]]},{"h":[3.9,7.6],"b":[[73,57,22,-38]]},{"h":[4.4,6.5],"b":[[119,-57,100,-42]]},{"h":[4.6,7.9],"b":[[279,-79,246,-1.4]]}]},
    {"name":"3 этаж","short":"3","id":"Third_Floor","svg":true,"ext":[{"h":[5.7,1000],"b":[[243,190,165,125]]},{"h":[7.7,11.3],"b":[[73,-73,22,-38]]},{"h":[6.7,11.6],"b":[[126,-64,88,-35]]},{"h":[8,11.1],"b":[[279,-79,246,-1.4]]}]},
    {"name":"4 этаж","short":"4","id":"f:4th-floor","ext":[{"h":[11.2,54.7],"b":[[279,-79,246,-1.4]]}]},
    {"name":"Подвалы","short":"−1","id":"Underground_Level","svg":true,"ext":[{"h":[-1000,0.5],"b":[[635,-137,620,-125],[473,-122,458,-110],[314,-173,308,-184],[349,-88,323,-32],[219,-158,193,-137],[122,-61,88,-40]]}]}
  ] },
  "factory": { ground: "1 этаж", floors: [
    {"name":"2 этаж","short":"2","id":"Second_Floor","svg":true,"ext":[{"h":[3,6]}]},
    {"name":"3 этаж","short":"3","id":"Third_Floor","svg":true,"ext":[{"h":[6,10000]}]},
    {"name":"Подвал и туннели","short":"−1","id":"Basement","svg":true,"ext":[{"h":[-10000,-1]}]}
  ] },
  "ground-zero": { ground: "1 этаж и улица", floors: [
    {"name":"2 этаж","short":"2","id":"Second_Floor","svg":true,"ext":[{"h":[28,32.3]},{"h":[26,31],"b":[[98,216,91,228]]}]},
    {"name":"3 этаж","short":"3","id":"Third_Floor","svg":true,"ext":[{"h":[32.3,1000]}]},
    {"name":"Подземный гараж","short":"−1","id":"Underground_Level","svg":true,"ext":[{"h":[-1000,21],"b":[[117,-100,43,190],[143,49,117,80]]}]}
  ] },
  "interchange": { ground: "1 этаж и улица", floors: [
    {"name":"2 этаж","short":"2","id":"First_Floor","svg":true,"ext":[{"h":[25,34],"b":[[120,218,-222,-327]]}]},
    {"name":"3 этаж","short":"3","id":"Second_Floor","svg":true,"ext":[{"h":[34,1000],"b":[[120,218,-222,-327]]}]}
  ] },
  "reserve": { ground: "1 этаж и улица", floors: [
    {"name":"2 этаж","short":"2","id":"f:2nd-floor","ext":[{"h":[22.1,25.7],"b":[[1,164,-17,199]]},{"h":[-3.5,-0.64],"b":[[-77,26,-177,106],[62,59,51,108]]},{"h":[-3.5,-0.64],"b":[[-104,-37,-177,5]]},{"h":[-3.9,-0.6],"b":[[-47,-47,-85,-18]]},{"h":[-4.3,-2.2],"b":[[-19.91,-13,-78,39]]},{"h":[-3.8,-1.1],"b":[[99,-50,-2,7]]},{"h":[-1.9,11.3],"b":[[191,-175,137,-120]]},{"h":[1,8],"b":[[-109,-156,-119,-147],[289,-92,299,-82],[3,-210,-7,-200],[195,-260,185,-250],[276,17,266,27]]},{"h":[-4.1,-1.2],"b":[[-128,-139,-146,-120]]}]},
    {"name":"3 этаж","short":"3","id":"f:3rd-floor","ext":[{"h":[25.7,29.3],"b":[[1,164,-17,199]]},{"h":[-0.64,2.23],"b":[[-77,26,-177,106]]},{"h":[-0.64,2.23],"b":[[-104,-37,-177,5]]},{"h":[-0.6,10],"b":[[-47,-47,-85,-18]]},{"h":[-2.2,2.14],"b":[[-19.91,-13,-78,39]]},{"h":[-1.1,1.6],"b":[[99,-50,-2,7]]}]},
    {"name":"4 этаж","short":"4","id":"f:4th-floor","ext":[{"h":[29.3,36],"b":[[1,164,-17,199]]},{"h":[2.23,5],"b":[[-77,26,-177,106]]},{"h":[2.15,6.6],"b":[[-19.91,-13,-78,39]]},{"h":[1.6,4.7],"b":[[99,-50,-2,7]]}]},
    {"name":"5 этаж","short":"5","id":"f:5th-floor","ext":[{"h":[5,9.5],"b":[[-77,26,-177,106]]}]},
    {"name":"Бункеры","short":"−1","id":"Bunkers","svg":true,"ext":[{"h":[-10000,-7.27],"b":[[128,-208,18,-33],[-46,-42,-176,127]]},{"h":[-10000,-12],"b":[[-40,124,-124,189]]},{"h":[-10000,18],"b":[[23,173,-65,189]]},{"h":[-7.27,-3.2],"b":[[74,-196,19,-149]]},{"h":[-11,-4.6],"b":[[-246,-79,-274,-53],[238,-26,126,45]]}]}
  ] },
  "shoreline": { ground: "1 этаж и улица", floors: [
    {"name":"2 этаж","short":"2","id":"Second_Floor","svg":true,"ext":[{"h":[-1,2]}]},
    {"name":"3 этаж","short":"3","id":"Third_Floor","svg":true,"ext":[{"h":[2,1000]}]},
    {"name":"Подвалы","short":"−1","id":"Underground_Level","svg":true,"ext":[{"h":[-1000,-5],"b":[[-137,-68,-237,-104],[-234,-134,-268,-163]]}]}
  ] },
  "streets-of-tarkov": { ground: "1 этаж и улица", floors: [
    {"name":"2 этаж","short":"2","id":"Second_Floor","svg":true,"ext":[{"h":[10,15]},{"h":[5,10],"b":[[-190,222,-162,237.5]]}]},
    {"name":"3 этаж","short":"3","id":"Third_Floor","svg":true,"ext":[{"h":[15,20]}]},
    {"name":"4 этаж","short":"4","id":"Fourth_Floor","svg":true,"ext":[{"h":[20,25]}]},
    {"name":"5 этаж","short":"5","id":"Fifth_Floor","svg":true,"ext":[{"h":[25,10000]}]},
    {"name":"Подземный уровень","short":"−1","id":"Underground_Level","svg":true,"ext":[{"h":[-10000,-6]},{"h":[-10000,0],"b":[[-13,-16,28,33]]},{"h":[-10000,2],"b":[[151,344,275,418]]}]}
  ] },
  "the-lab": { ground: "1 уровень", floors: [
    {"name":"2 уровень","short":"2","id":"2nd","url":"https://assets.tarkov.dev/maps/labs_v4/2nd/{z}/{x}/{y}.png","ext":[{"h":[3,10000],"b":[[-101,-422,-271,-270]]}]},
    {"name":"Технический уровень","short":"−1","id":"technical","url":"https://assets.tarkov.dev/maps/labs_v4/technical/{z}/{x}/{y}.png","ext":[{"h":[-10000,-0.9]}]}
  ] },
  "icebreaker": { ground: "0 · Лазарет", floors: [
    {"name":"1 · Вертолётная площадка","short":"1","id":"1_helipad","url":"https://maps.tarkov.dev/icebreaker/1_helipad/{z}/{x}/{y}.png","ext":[{"h":[20.8,23.5]}]},
    {"name":"2 · Спортзал и столовая","short":"2","id":"2_gym_canteen","url":"https://maps.tarkov.dev/icebreaker/2_gym_canteen/{z}/{x}/{y}.png","ext":[{"h":[23.5,26.4]}]},
    {"name":"3 · Архив","short":"3","id":"3_archives","url":"https://maps.tarkov.dev/icebreaker/3_archives/{z}/{x}/{y}.png","ext":[{"h":[26.4,29.1]}]},
    {"name":"4 · Конференц-зал","short":"4","id":"4_conference_room","url":"https://maps.tarkov.dev/icebreaker/4_conference_room/{z}/{x}/{y}.png","ext":[{"h":[29.1,31.6]}]},
    {"name":"5 · Каюты","short":"5","id":"5_cabins","url":"https://maps.tarkov.dev/icebreaker/5_cabins/{z}/{x}/{y}.png","ext":[{"h":[31.6,34.4]}]},
    {"name":"6 · Офицерская палуба","short":"6","id":"6_officers_deck","url":"https://maps.tarkov.dev/icebreaker/6_officers_deck/{z}/{x}/{y}.png","ext":[{"h":[34.4,37.1]}]},
    {"name":"7 · Лестницы (закрыты)","short":"7","id":"7_stairs_blocked","url":"https://maps.tarkov.dev/icebreaker/7_stairs_blocked/{z}/{x}/{y}.png","ext":[{"h":[37.1,39.8]}]},
    {"name":"8 · Мостик","short":"8","id":"8_bridge","url":"https://maps.tarkov.dev/icebreaker/8_bridge/{z}/{x}/{y}.png","ext":[{"h":[39.8,43]}]},
    {"name":"9 · Крыша мостика","short":"9","id":"9_bridge_roof","url":"https://maps.tarkov.dev/icebreaker/9_bridge_roof/{z}/{x}/{y}.png","ext":[{"h":[43,10000]}]},
    {"name":"−3 · Машинное отделение","short":"−3","id":"-3_engine_room","url":"https://maps.tarkov.dev/icebreaker/-3_engine_room/{z}/{x}/{y}.png","ext":[{"h":[-100,12.9]}]},
    {"name":"−2 · Топливные насосы","short":"−2","id":"-2_fuel_pumps","url":"https://maps.tarkov.dev/icebreaker/-2_fuel_pumps/{z}/{x}/{y}.png","ext":[{"h":[5.7,15.6]}]},
    {"name":"−1 · Склад и охрана","short":"−1","id":"-1_storage_security","url":"https://maps.tarkov.dev/icebreaker/-1_storage_security/{z}/{x}/{y}.png","ext":[{"h":[15.6,18.2]}]}
  ] },
};
